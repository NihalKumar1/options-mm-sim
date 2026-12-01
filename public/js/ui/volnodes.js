import { NODES } from "../engine/nodecurve.js";
import { formatFixed } from "./format.js";
import { isTyping } from "./controls.js";

const KEY_CODES = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6"];

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function tickButton(text, label, onClick) {
  const btn = el("button", "node-btn", text);
  btn.type = "button";
  btn.setAttribute("aria-label", label);
  btn.addEventListener("click", onClick);
  return btn;
}

function nodeTitle(node, i) {
  const side = node.type === "put" ? "put" : "call";
  return `${node.deltaAbs * 100}-delta ${side} point of your vol curve. Keys: ${i + 1} raises, Shift+${i + 1} lowers.`;
}

export function createVolNodes(root, tickRoot, { scenario, dispatch }) {
  let tickPts = scenario.volTickPts;
  root.replaceChildren();
  tickRoot.replaceChildren();

  const ups = el("div", "node-row");
  const values = el("div", "node-row node-values mono");
  const downs = el("div", "node-row");
  const labels = el("div", "node-row node-labels muted");
  const valueCells = [];
  const bump = (node, sign) => dispatch({ type: "bumpVol", payload: { node, deltaPts: sign * tickPts } });

  NODES.forEach((node, i) => {
    const title = nodeTitle(node, i);
    const up = tickButton("+", `${node.label} up`, () => bump(i, 1));
    const down = tickButton("−", `${node.label} down`, () => bump(i, -1));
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

  const tickInput = el("input", "node-tick mono");
  Object.assign(tickInput, { type: "number", step: "0.01", min: "0.01", title: "Vol points per click", value: String(tickPts) });
  tickInput.addEventListener("change", () => {
    const parsed = Number(tickInput.value);
    if (tickInput.value.trim() !== "" && Number.isFinite(parsed) && parsed > 0) tickPts = parsed;
    tickInput.value = String(tickPts);
  });
  const tickLabel = el("label", "node-tick-label muted", "Tick ");
  tickLabel.append(tickInput, " vol pts");
  tickLabel.title = "Vol points per click. Keys 1–6 raise nodes 1–6, Shift+1–6 lower them.";
  tickRoot.append(el("span", "muted node-keys", "Keys 1–6 / Shift+1–6"), tickLabel);

  root.append(ups, values, downs, labels);

  document.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return;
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
