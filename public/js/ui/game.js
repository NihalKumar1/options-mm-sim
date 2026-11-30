import { initState, step, isFinished, applyPlayerActions } from "../engine/engine.js";
import { createActionQueue } from "../engine/queue.js";
import { quoteBoard } from "../engine/state.js";
import { atmStrike } from "../engine/strikes.js";
import { emptyPositions } from "../engine/positions.js";
import { createBoard, updateBoard } from "./board.js";
import { createControls, isTyping } from "./controls.js";
import { createOverridePopover } from "./overrides.js";
import { createRiskPanel, ZERO_RISK } from "./riskpanel.js";
import { createHud } from "./hud.js";
import { createOrdersList } from "./orders.js";
import { drawSmile, drawHistory } from "./charts.js";

export const MS_PER_STEP = 1000;

function emptyHistory() {
  return { F: [], atmPts: [] };
}

export function createGame({ seed, scenario, tape, elements }) {
  const optionTick = scenario.options.optionTick;
  const numSteps = scenario.time.numSteps;
  const queue = createActionQueue();
  const positions = emptyPositions();

  let state = initState(scenario, tape);
  let prevF = null;
  let timer = null;
  let priceMode = "decimal";
  let history = emptyHistory();

  const previewPlayer = () => applyPlayerActions(state.player, queue.pending(), optionTick);

  function record() {
    history.F.push(state.F);
    history.atmPts.push(state.player.volParams.atm);
  }

  function dispatch(action) {
    if (isFinished(state)) return;
    try {
      applyPlayerActions(previewPlayer(), [action], optionTick);
    } catch (error) {
      console.warn(`Ignored an invalid action: ${error.message}`);
      return;
    }
    queue.push(action, state.step);
    render();
  }

  const popover = createOverridePopover({ getState: previewPlayer, dispatch, optionTick });
  const board = createBoard(elements.board, state.strikes, { onStrikeMenu: popover.open });
  const riskPanel = createRiskPanel(elements.riskPanel);
  const orders = createOrdersList(elements.orders);
  const controls = createControls(elements.controls, {
    scenario,
    getState: previewPlayer,
    dispatch,
    isPopoverOpen: popover.isOpen,
    onPriceModeChange: (mode) => {
      priceMode = mode;
      render();
    },
  });
  const hud = createHud(elements.hud, { seed, scenario, msPerStep: MS_PER_STEP, onStart: start, onPause: pause, onReset: reset });

  function render() {
    const player = previewPlayer();
    const rows = quoteBoard(player, state.F, state.tYears, scenario.time.rate, state.strikes, optionTick);
    updateBoard(board, rows, { atmStrike: atmStrike(state.strikes, state.F), priceMode, positions, playerState: player });
    drawSmile(elements.smile, { strikes: state.strikes, volPts: rows.map((row) => row.call.volPts), F: state.F });
    drawHistory(elements.history, { ...history, numSteps });
    riskPanel.update(ZERO_RISK, positions);
    controls.update(player, { queued: queue.size() });
    hud.update({ step: state.step, F: state.F, prevF, daysToExpiry: state.daysToExpiry, running: timer !== null, finished: isFinished(state) });
  }

  function tick() {
    if (isFinished(state)) {
      pause();
      return;
    }
    prevF = state.F;
    const result = step(state, queue.drain());
    state = result.state;
    record();
    for (const event of result.events) {
      if (event.type === "ordersArrived") orders.push(event.orders);
    }
    if (isFinished(state)) stopTimer();
    render();
  }

  function stopTimer() {
    if (timer !== null) clearInterval(timer);
    timer = null;
  }

  function start() {
    if (timer !== null || isFinished(state)) return;
    timer = setInterval(tick, MS_PER_STEP);
    render();
  }

  function pause() {
    stopTimer();
    render();
  }

  function reset() {
    stopTimer();
    queue.clear();
    state = initState(scenario, tape);
    prevF = null;
    history = emptyHistory();
    record();
    orders.clear();
    render();
  }

  function togglePause() {
    if (timer !== null) pause();
    else start();
  }

  function isSpace(event) {
    return event.key === " " && !event.ctrlKey && !event.metaKey && !event.altKey && !isTyping(event.target);
  }

  document.addEventListener("keydown", (event) => {
    if (!isSpace(event)) return;
    event.preventDefault();
    if (!event.repeat) togglePause();
  });
  document.addEventListener("keyup", (event) => {
    if (isSpace(event)) event.preventDefault();
  });
  window.addEventListener("resize", render);

  record();
  render();

  return { start, pause, reset };
}
