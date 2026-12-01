import { initState, step, isFinished, applyPlayerActions } from "../engine/engine.js";
import { createActionQueue } from "../engine/queue.js";
import { quoteBoard } from "../engine/state.js";
import { NODES, atmVolPts, nodeStrikes, steepenVolShiftPtsByStrike } from "../engine/nodecurve.js";
import { atmStrike } from "../engine/strikes.js";
import { aggregateGreeks, marksFromBoard, pnl } from "../engine/positions.js";
import { bookFromQuotes } from "../engine/matching.js";
import { createBoard, updateBoard, flashFills, recenterBoard } from "./board.js";
import { createControls } from "./controls.js";
import { createVolNodes } from "./volnodes.js";
import { createOverridePopover } from "./overrides.js";
import { createRiskPanel } from "./riskpanel.js";
import { createHud, formatClock } from "./hud.js";
import { createTicker } from "./orders.js";
import { createTradeList } from "./trades.js";
import { createFuturesBox } from "./futures.js";
import { createComboPanel } from "./combos.js";
import { createClickSizes } from "./clicksizes.js";
import { createLayout } from "./layout.js";
import { liveCombos } from "../engine/trading.js";
import { drawSmile, drawHistory } from "./charts.js";
import { createGameOver } from "./gameover.js";
import { finalScore } from "../engine/scoring.js";
import { randomSeed, playUrl } from "./seedpick.js";
import { createDebugOverlay } from "./debug.js";

export const MS_PER_STEP = 1000;
const SMILE_COLOR = "--link";
const SMILE_PAD_RIGHT_PX = 56;

function emptyHistory() {
  return { F: [], atmPts: [], pnlDollars: [] };
}

function eventsOfType(events, ...types) {
  return events.filter((event) => types.includes(event.type));
}

export function createGame({ seed, scenario, tape, elements, debug = false }) {
  const optionTick = scenario.options.optionTick;
  const multiplier = scenario.options.multiplier;
  const numSteps = scenario.time.numSteps;
  const queue = createActionQueue();
  const timeOf = (s) => formatClock(s * MS_PER_STEP);

  let state = initState(scenario, tape);
  let prevF = null;
  let timer = null;
  let priceMode = "decimal";
  let history = emptyHistory();

  const previewPlayer = () => applyPlayerActions(state.player, queue.pending(), optionTick);

  function record() {
    history.F.push(state.F);
    history.atmPts.push(atmVolPts(state.player.nodeVolPts, state.tYears));
    history.pnlDollars.push(state.pnlDollars);
  }

  function dispatch(actionOrList) {
    if (isFinished(state)) return;
    const actions = Array.isArray(actionOrList) ? actionOrList : [actionOrList];
    try {
      applyPlayerActions(previewPlayer(), actions, optionTick);
    } catch (error) {
      console.warn(`Ignored an invalid action: ${error.message}`);
      return;
    }
    for (const action of actions) queue.push(action, state.step);
    render();
  }

  const clickSizes = createClickSizes();
  const popover = createOverridePopover({ getState: previewPlayer, dispatch, optionTick });
  const board = createBoard(elements.board, state.strikes, {
    onStrikeMenu: popover.open,
    onCompetitorClick: (target, button) => dispatch({ type: "hitCompetitor", payload: { ...target, size: clickSizes.sizeFor(button) } }),
  });
  const comboPanel = createComboPanel(elements.combos, {
    onTrade: (target, button) => dispatch({ type: "tradeCombo", payload: { ...target, qty: clickSizes.sizeFor(button) } }),
  });
  const riskPanel = createRiskPanel(elements.riskPanel);
  const ticker = createTicker(elements.ticker, { timeOf });
  const trades = createTradeList(elements.trades, { timeOf });
  const futuresBox = createFuturesBox(elements.futures, { scenario, dispatch });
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
  const volNodes = createVolNodes(
    { nodesRoot: elements.volNodes, tickRoot: elements.volTick, shiftRoot: elements.volShift, skewRoot: elements.volSkew },
    { scenario, dispatch, getState: previewPlayer, getTYears: () => state.tYears },
  );
  const hud = createHud(elements.hud, {
    seed,
    scenario,
    msPerStep: MS_PER_STEP,
    onStart: start,
    onReset: reset,
    onResults: () => gameOver.reopen(),
    onResetLayout: () => layout.reset(),
    clickSizesEl: clickSizes.element,
  });
  const gameOver = createGameOver(elements.gameover, {
    seed,
    engineVersion: scenario.engineVersion,
    msPerStep: MS_PER_STEP,
    onPlayAgain: () => reset(),
    onNewSeed: () => {
      window.location.href = playUrl(randomSeed());
    },
  });

  const debugOverlay = debug ? createDebugOverlay(elements.debug, { tape, numSteps }) : null;

  function showResults() {
    gameOver.show({
      scenario,
      score: finalScore(state, tape, scenario),
      playerNodeVolPts: state.player.nodeVolPts,
      tYears: state.tYears,
      trueEnd: tape.trueVol[numSteps],
      trueAtmPath: tape.trueVol.map((curvePts) => curvePts.atm),
      F: tape.F[numSteps],
      strikes: state.strikes,
      history,
      numSteps,
    });
  }

  function render() {
    const player = previewPlayer();
    const rows = quoteBoard(player, state.F, state.tYears, scenario.time.rate, state.strikes, optionTick);
    updateBoard(board, rows, {
      atmStrike: atmStrike(state.strikes, state.F),
      priceMode,
      positions: state.positions,
      playerState: player,
      competitorBook: bookFromQuotes(state.competitorQuotes),
    });
    const skewShiftPtsByStrike = steepenVolShiftPtsByStrike(player.nodeVolPts, state.tYears, state.F, state.strikes);
    comboPanel.update({ combos: liveCombos(state), rows, priceMode, skewShiftPtsByStrike });
    const greeks = aggregateGreeks(state.positions, rows, state.F, multiplier);
    const pnlDollars = pnl(state.positions, marksFromBoard(rows, state.F), multiplier);
    riskPanel.update({ ...greeks, pnlDollars }, state.positions, { breaches: state.breaches, limits: scenario.risk });
    futuresBox.update({ F: state.F, futuresPosition: state.positions.futures, deltaContracts: greeks.deltaContracts });
    const nodeKs = nodeStrikes(player.nodeVolPts, state.F, state.tYears);
    const nodes = nodeKs.map((K, i) => ({ K, volPts: player.nodeVolPts[i], label: NODES[i].label }));
    drawSmile(elements.smile, { strikes: state.strikes, curves: [{ volPts: rows.map((row) => row.call.volPts), color: SMILE_COLOR }], F: state.F, nodes, padRight: SMILE_PAD_RIGHT_PX });
    drawHistory(elements.history, { ...history, numSteps });
    controls.update(player, { queued: queue.size() });
    volNodes.update(player);
    debugOverlay?.update({ step: state.step, nodeVolPts: player.nodeVolPts, nodeKs, F: state.F, playerAtmPath: history.atmPts });
    hud.update({ step: state.step, F: state.F, prevF, daysToExpiry: state.daysToExpiry, running: timer !== null, finished: isFinished(state) });
  }

  function tick() {
    if (isFinished(state)) {
      stopTimer();
      render();
      return;
    }
    prevF = state.F;
    const result = step(state, queue.drain());
    state = result.state;
    record();
    const fills = eventsOfType(result.events, "fill");
    trades.push(fills);
    trades.notify(eventsOfType(result.events, "actionRejected"));
    ticker.push(eventsOfType(result.events, "marketTrade", "noTrade"));
    if (isFinished(state)) stopTimer();
    render();
    flashFills(board, fills);
    if (state.gameOver) showResults();
  }

  function stopTimer() {
    if (timer !== null) clearInterval(timer);
    timer = null;
  }

  function start() {
    if (timer !== null || isFinished(state) || state.step > 0) return;
    timer = setInterval(tick, MS_PER_STEP);
    render();
  }

  function reset() {
    stopTimer();
    queue.clear();
    gameOver.clear();
    state = initState(scenario, tape);
    prevF = null;
    history = emptyHistory();
    record();
    ticker.clear();
    trades.clear();
    comboPanel.clear();
    recenterBoard(board);
    render();
  }

  record();
  const layout = createLayout(elements.layout, {
    onResize: () => {
      recenterBoard(board);
      render();
    },
  });
  render();

  return { start, reset };
}
