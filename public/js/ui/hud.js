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

export function createHud(root, { seed, scenario, msPerStep, onStart, onPause, onReset, onResults }) {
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
  const pauseBtn = el("button", "", "Pause");
  const resetBtn = el("button", "", "Reset");
  const resultsBtn = el("button", "primary", "Results");
  resultsBtn.hidden = true;
  for (const btn of [startBtn, pauseBtn, resetBtn, resultsBtn]) btn.type = "button";
  resultsBtn.title = "Show the Game Over results again";
  startBtn.title = "Start or resume the clock";
  pauseBtn.title = "Pause the clock (Space)";
  resetBtn.title = "Restart this seed from the beginning";
  startBtn.addEventListener("click", onStart);
  pauseBtn.addEventListener("click", onPause);
  resetBtn.addEventListener("click", onReset);
  resultsBtn.addEventListener("click", onResults);
  const status = el("span", "hud-status");
  const buttons = el("span", "hud-buttons");
  buttons.append(resultsBtn, startBtn, pauseBtn, resetBtn, status);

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
    startBtn.disabled = running || finished;
    startBtn.textContent = step > 0 && !finished ? "Resume" : "Start";
    pauseBtn.disabled = !running;
    resultsBtn.hidden = !finished;
    status.textContent = finished ? "Finished" : running ? "Running" : step === 0 ? "Ready" : "Paused";
    status.classList.toggle("finished", finished);
  }

  return { update };
}
