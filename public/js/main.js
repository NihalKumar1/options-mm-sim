import { tYearsFromDays } from "./engine/pricing.js";
import { buildStrikes, atmStrike } from "./engine/strikes.js";
import { initPlayerState, quoteBoard, applyAction } from "./engine/state.js";
import { emptyPositions } from "./engine/positions.js";
import { createBoard, updateBoard } from "./ui/board.js";
import { createControls } from "./ui/controls.js";
import { createOverridePopover } from "./ui/overrides.js";
import { createRiskPanel, ZERO_RISK } from "./ui/riskpanel.js";
import { drawSmile } from "./ui/charts.js";
import { formatFixed } from "./ui/format.js";

const FIXTURE_URL = "/scenarios/fixtures/board-test.json";

async function loadScenario() {
  const response = await fetch(FIXTURE_URL);
  if (!response.ok) throw new Error(`Could not load ${FIXTURE_URL} (HTTP ${response.status})`);
  return response.json();
}

function fillHud(scenario, F) {
  document.getElementById("hud-label").textContent = `Fixture: ${scenario.title}`;
  document.getElementById("hud-symbol").textContent = scenario.underlying.symbol;
  document.getElementById("hud-f").textContent = formatFixed(F, 2);
  document.getElementById("hud-dte").textContent = formatFixed(scenario.time.daysAtStart, 1);
  document.getElementById("hud-r").textContent = `${formatFixed(scenario.time.rate * 100, 2)}%`;
}

function start(scenario) {
  const strikes = buildStrikes(scenario);
  const F = scenario.underlying.F0;
  const tYears = tYearsFromDays(scenario.time.daysAtStart);
  const r = scenario.time.rate;
  const optionTick = scenario.options.optionTick;
  const atm = atmStrike(strikes, F);
  const positions = emptyPositions();
  const risk = ZERO_RISK;

  let playerState = initPlayerState(scenario);
  let priceMode = "decimal";

  const getState = () => playerState;
  const smileCanvas = document.getElementById("smile");
  const riskPanel = createRiskPanel(document.getElementById("risk-panel"));
  const popover = createOverridePopover({ getState, dispatch, optionTick });
  const board = createBoard(document.getElementById("board"), strikes, { onStrikeMenu: popover.open });
  const controls = createControls(document.getElementById("controls"), {
    scenario,
    getState,
    dispatch,
    isPopoverOpen: popover.isOpen,
    onPriceModeChange: (mode) => {
      priceMode = mode;
      render();
    },
  });

  function render() {
    const rows = quoteBoard(playerState, F, tYears, r, strikes, optionTick);
    updateBoard(board, rows, { atmStrike: atm, priceMode, positions, playerState });
    drawSmile(smileCanvas, { strikes, volPts: rows.map((row) => row.call.volPts), F });
    riskPanel.update(risk, positions);
    controls.update(playerState);
  }

  function dispatch(action) {
    playerState = applyAction(playerState, action, optionTick);
    render();
  }

  fillHud(scenario, F);
  window.addEventListener("resize", render);
  render();
}

loadScenario()
  .then(start)
  .catch((error) => {
    const banner = document.getElementById("load-error");
    banner.textContent = error.message;
    banner.hidden = false;
  });
