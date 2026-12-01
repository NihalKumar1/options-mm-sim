import { roundToTick } from "../engine/pricing.js";
import { formatFixed } from "./format.js";

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function item(label) {
  const wrap = el("span", "hud-item");
  const value = el("strong");
  wrap.append(label ? `${label} ` : "", value);
  return { wrap, value };
}

export function formatClock(ms) {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

export function createHud(root, { seed, scenario, msPerStep, onStart, onReset, onResults, onResetLayout, clickSizesEl }) {
  const { numSteps } = scenario.time;
  const futuresTick = scenario.underlying.futuresTick;
  root.replaceChildren();

  const seedItem = item("Seed");
  seedItem.value.textContent = String(seed);
  const stepItem = item("Step");
  const clockItem = item("");
  const fItem = item(`${scenario.underlying.symbol} F`);
  const arrow = el("span", "f-arrow");
  fItem.wrap.append(arrow);
  const dteItem = item("DTE");
  const rItem = item("r");
  rItem.value.textContent = `${formatFixed(scenario.time.rate * 100, 2)}%`;

  const startBtn = el("button", "primary", "Start");
  const resetBtn = el("button", "", "Reset");
  const resultsBtn = el("button", "primary", "Results");
  const layoutBtn = el("button", "layout-reset", "Reset layout");
  resultsBtn.hidden = true;
  for (const btn of [startBtn, resetBtn, resultsBtn, layoutBtn]) btn.type = "button";
  layoutBtn.title = "Put every panel back where it started. Drag a panel's title bar to move it; drag the gaps between panels to resize.";
  layoutBtn.addEventListener("click", onResetLayout);
  resultsBtn.title = "Show the Game Over results again";
  startBtn.title = "Start the clock. It runs to the end once started.";
  resetBtn.title = "Restart this seed from the beginning";
  startBtn.addEventListener("click", onStart);
  resetBtn.addEventListener("click", onReset);
  resultsBtn.addEventListener("click", onResults);
  const status = el("span", "hud-status");
  const buttons = el("span", "hud-buttons");
  buttons.append(clickSizesEl, layoutBtn, resultsBtn, startBtn, resetBtn, status);

  root.append(seedItem.wrap, stepItem.wrap, clockItem.wrap, fItem.wrap, dteItem.wrap, rItem.wrap, buttons);

  const totalClock = formatClock(numSteps * msPerStep);

  function update({ step, F, prevF, daysToExpiry, running, finished }) {
    stepItem.value.textContent = `${step}/${numSteps}`;
    clockItem.value.textContent = `${formatClock(step * msPerStep)} / ${totalClock}`;
    fItem.value.textContent = formatFixed(roundToTick(F, futuresTick, "nearest"), 2);
    const up = prevF !== null && F > prevF;
    const down = prevF !== null && F < prevF;
    fItem.wrap.classList.toggle("up", up);
    fItem.wrap.classList.toggle("down", down);
    arrow.textContent = up ? "▲" : down ? "▼" : "";
    dteItem.value.textContent = formatFixed(daysToExpiry, 2);
    startBtn.disabled = running || finished || step > 0;
    resultsBtn.hidden = !finished;
    status.textContent = finished ? "Finished" : running ? "Running" : "Ready";
    status.classList.toggle("finished", finished);
  }

  return { update };
}
