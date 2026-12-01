import { NODES, steepenNodeBumpsPts } from "../engine/nodecurve.js";
import { formatFixed } from "./format.js";
import { isTyping } from "./controls.js";

const KEY_CODES = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6"];
const SHIFT_KEYS = { ArrowUp: 1, ArrowDown: -1 };
const DEFAULT_SKEW_TICK_PTS = 0.1;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function tickButton(text, label, onClick, className = "node-btn") {
  const btn = el("button", className, text);
  btn.type = "button";
  btn.setAttribute("aria-label", label);
  btn.addEventListener("click", onClick);
  return btn;
}

function nodeTitle(node, i) {
  const side = node.type === "put" ? "put" : "call";
  return `${node.deltaAbs * 100}-delta ${side} point of your vol curve. Keys: ${i + 1} raises, Shift+${i + 1} lowers.`;
}

function buildShiftButtons(shiftRoot, shiftAll) {
  shiftRoot.replaceChildren();
  const up = tickButton("▲", "Raise the whole vol curve", () => shiftAll(1), "shift-btn shift-up");
  const down = tickButton("▼", "Lower the whole vol curve", () => shiftAll(-1), "shift-btn shift-down");
  up.title = "Raise all six points by one tick (Up arrow key)";
  down.title = "Lower all six points by one tick (Down arrow key)";
  shiftRoot.append(up, down);
}

function tickInputLabel(text, unitText, title, initial, onChange) {
  let value = initial;
  const input = el("input", "node-tick mono");
  Object.assign(input, { type: "number", step: "0.01", min: "0.01", title, value: String(value) });
  input.addEventListener("change", () => {
    const parsed = Number(input.value);
    if (input.value.trim() !== "" && Number.isFinite(parsed) && parsed > 0) value = parsed;
    input.value = String(value);
    onChange(value);
  });
  const label = el("label", "node-tick-label muted", text);
  label.append(input, unitText);
  label.title = title;
  return label;
}

function buildSkewRow(skewRoot, { getState, getTYears, dispatch }) {
  let skewTickPts = DEFAULT_SKEW_TICK_PTS;
  skewRoot.replaceChildren();
  const steepen = (sign) => {
    const bumps = steepenNodeBumpsPts(getState().nodeVolPts, getTYears(), sign * skewTickPts);
    dispatch(bumps.map((deltaPts, node) => ({ type: "bumpVol", payload: { node, deltaPts } })));
  };
  const hint = "Moves each point by tick × ln(F/K) / 0.10, the hidden curve's skew units: the wings move most, ATM barely moves.";
  const up = tickButton("▲", "Steepen put skew", () => steepen(1), "skew-btn skew-up");
  const down = tickButton("▼", "Flatten put skew", () => steepen(-1), "skew-btn skew-down");
  up.title = `Steepen put skew: puts up, calls down. ${hint}`;
  down.title = `Flatten put skew: puts down, calls up. ${hint}`;
  const name = el("span", "skew-name", "Skew");
  name.title = hint;
  const tick = tickInputLabel("Tick ", " skew pts", "Skew points per click", skewTickPts, (value) => {
    skewTickPts = value;
  });
  skewRoot.append(name, up, down, tick);
}

export function createVolNodes({ nodesRoot: root, tickRoot, shiftRoot, skewRoot }, { scenario, dispatch, getState, getTYears }) {
  let tickPts = scenario.volTickPts;
  root.replaceChildren();
  tickRoot.replaceChildren();

  const ups = el("div", "node-row");
  const values = el("div", "node-row node-values mono");
  const downs = el("div", "node-row");
  const labels = el("div", "node-row node-labels muted");
  const valueCells = [];
  const bump = (node, sign) => dispatch({ type: "bumpVol", payload: { node, deltaPts: sign * tickPts } });
  const shiftAll = (sign) => dispatch(NODES.map((_, node) => ({ type: "bumpVol", payload: { node, deltaPts: sign * tickPts } })));
  buildShiftButtons(shiftRoot, shiftAll);

  NODES.forEach((node, i) => {
    const title = nodeTitle(node, i);
    const up = tickButton("▲", `${node.label} up`, () => bump(i, 1));
    const down = tickButton("▼", `${node.label} down`, () => bump(i, -1));
    up.title = title;
    down.title = title;
    const value = el("span", "node-value");
    value.title = title;
    valueCells.push(value);
    ups.append(up);
    values.append(value);
    downs.append(down);
    labels.append(el("span", "", node.label));
  });

  const tickLabel = tickInputLabel("Tick ", " vol pts", "Vol points per click", tickPts, (value) => {
    tickPts = value;
  });
  tickLabel.title = "Vol points per click. Keys 1–6 raise nodes 1–6, Shift+1–6 lower them, Up/Down arrows move the whole curve.";
  const keys = el("span", "muted node-keys", "Keys 1–6 / Shift+1–6 / ↑↓");
  keys.title = tickLabel.title;
  tickRoot.append(keys, tickLabel);

  root.append(ups, values, downs, labels);
  buildSkewRow(skewRoot, { getState, getTYears, dispatch });

  document.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return;
    if (SHIFT_KEYS[event.key] !== undefined) {
      event.preventDefault();
      shiftAll(SHIFT_KEYS[event.key]);
      return;
    }
    const node = KEY_CODES.indexOf(event.code);
    if (node < 0) return;
    event.preventDefault();
    bump(node, event.shiftKey ? -1 : 1);
  });

  function update(player) {
    player.nodeVolPts.forEach((pts, i) => {
      const text = formatFixed(pts, 2);
      if (valueCells[i].textContent !== text) valueCells[i].textContent = text;
    });
  }

  return { update };
}
