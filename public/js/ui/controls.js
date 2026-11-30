import { formatFixed, formatSigned } from "./format.js";

const VOL_ROWS = [
  {
    field: "atm",
    label: "ATM",
    up: "q",
    down: "a",
    tooltip: "At-the-money vol in vol points. ▲ raises every option's theo, ▼ lowers it. Keys: Q / A.",
  },
  {
    field: "skew",
    label: "Skew",
    up: "w",
    down: "s",
    tooltip:
      "Vol change per 10% of log-moneyness. Negative skew means low strikes (OTM puts) carry higher vol. " +
      "▲ makes skew less negative: OTM puts get cheaper and OTM calls get dearer. ▼ does the opposite. Keys: W / S.",
  },
  {
    field: "curv",
    label: "Curv",
    up: "e",
    down: "d",
    tooltip: "Smile curvature. ▲ raises vol on both wings (far OTM puts and calls) relative to ATM. Keys: E / D.",
  },
];

function el(tag, attrs = {}, text) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === "className") node.className = value;
    else node.setAttribute(key, value);
  }
  if (text !== undefined) node.textContent = text;
  return node;
}

function numberInput(value, step, min, title) {
  const input = el("input", { type: "number", step: String(step), min: String(min), title });
  input.value = String(value);
  return input;
}

function parsePositive(text) {
  const value = Number(text);
  return text.trim() !== "" && Number.isFinite(value) && value > 0 ? value : null;
}

function parseSize(text) {
  const value = Number(text);
  return text.trim() !== "" && Number.isInteger(value) && value >= 0 ? value : null;
}

export function isTyping(target) {
  return target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
}

function buildVolRow(row, ticks, dispatch) {
  const wrap = el("div", { className: "vol-row", title: row.tooltip });
  const label = el("span", { className: "vol-label" }, row.label);
  const down = el("button", { type: "button", className: "tick-btn", "aria-label": `${row.label} down` }, "▼");
  const value = el("span", { className: "vol-value mono" });
  const up = el("button", { type: "button", className: "tick-btn", "aria-label": `${row.label} up` }, "▲");
  const tick = numberInput(ticks[row.field], 0.01, 0.01, `${row.label} tick size in vol points`);
  tick.className = "tick-input";
  const bumpBy = (sign) => dispatch({ type: "bumpVol", payload: { field: row.field, deltaPts: sign * ticks[row.field] } });
  down.addEventListener("click", () => bumpBy(-1));
  up.addEventListener("click", () => bumpBy(1));
  tick.addEventListener("change", () => {
    const parsed = parsePositive(tick.value);
    if (parsed !== null) ticks[row.field] = parsed;
    tick.value = String(ticks[row.field]);
  });
  wrap.append(label, down, value, up, tick);
  return { wrap, value, bumpBy };
}

function buildQuoteInputs(getState, dispatch, optionTick) {
  const wrap = el("div", { className: "quote-inputs" });
  const edge = numberInput(getState().edge, optionTick, optionTick, "Global edge in points (minimum one tick)");
  const size = numberInput(getState().quoteSize, 1, 0, "Global quote size in contracts (0 pulls every quote)");
  edge.addEventListener("change", () => {
    const value = Number(edge.value);
    if (edge.value.trim() !== "" && Number.isFinite(value)) dispatch({ type: "setEdge", payload: { edge: value } });
    edge.value = String(getState().edge);
  });
  size.addEventListener("change", () => {
    const value = parseSize(size.value);
    if (value !== null) dispatch({ type: "setQuoteSize", payload: { size: value } });
    size.value = String(getState().quoteSize);
  });
  const edgeLabel = el("label", {}, "Edge ");
  edgeLabel.append(edge);
  const sizeLabel = el("label", {}, "Size ");
  sizeLabel.append(size);
  wrap.append(edgeLabel, sizeLabel);
  return { wrap, edge, size };
}

export function createControls(root, { scenario, getState, dispatch, onPriceModeChange, isPopoverOpen }) {
  const ticks = { ...scenario.volTicks };
  const optionTick = scenario.options.optionTick;
  root.replaceChildren();

  const volTitle = el("h2", {}, "Vol curve");
  const header = el("div", { className: "vol-head muted" });
  header.append(el("span", {}, ""), el("span", {}, ""), el("span", {}, "pts"), el("span", {}, ""), el("span", {}, "tick"));
  const volRows = VOL_ROWS.map((row) => ({ ...row, ...buildVolRow(row, ticks, dispatch) }));

  const quoteTitle = el("h2", {}, "Quotes");
  const quoteInputs = buildQuoteInputs(getState, dispatch, optionTick);

  const pullBtn = el("button", { type: "button", className: "danger", title: "Pull every quote (Esc)" }, "Pull all");
  const requoteBtn = el("button", { type: "button", className: "primary", title: "Put your quotes back on" }, "Requote");
  const status = el("span", { className: "quote-status" });
  const queuedBadge = el("span", { className: "queued-badge", title: "Inputs apply at the next step" });
  pullBtn.addEventListener("click", () => dispatch({ type: "pullAll" }));
  requoteBtn.addEventListener("click", () => dispatch({ type: "requote" }));
  const pullRow = el("div", { className: "button-row" });
  pullRow.append(pullBtn, requoteBtn, status, queuedBadge);

  let priceMode = "decimal";
  const modeBtn = el("button", { type: "button", title: "Show prices in decimals or eighths (display only)" });
  const syncMode = () => { modeBtn.textContent = priceMode === "decimal" ? "Prices: decimal" : "Prices: eighths"; };
  modeBtn.addEventListener("click", () => {
    priceMode = priceMode === "decimal" ? "eighths" : "decimal";
    syncMode();
    onPriceModeChange(priceMode);
  });
  syncMode();

  const keys = el("p", { className: "muted keys" }, "Keys: Q/A ATM · W/S skew · E/D curv · F flatten Δ · Esc pull all · click a competitor price to trade it");

  root.append(volTitle, header, ...volRows.map((row) => row.wrap), quoteTitle, quoteInputs.wrap, pullRow, modeBtn, keys);

  document.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Escape") {
      if (isPopoverOpen()) return;
      event.preventDefault();
      dispatch({ type: "pullAll" });
      return;
    }
    if (isTyping(event.target)) return;
    const key = event.key.toLowerCase();
    for (const row of volRows) {
      if (key === row.up) { event.preventDefault(); row.bumpBy(1); return; }
      if (key === row.down) { event.preventDefault(); row.bumpBy(-1); return; }
    }
  });

  function update(state, { queued = 0 } = {}) {
    for (const row of volRows) {
      const value = state.volParams[row.field];
      row.value.textContent = row.field === "atm" ? formatFixed(value, 2) : formatSigned(value, 2);
    }
    if (document.activeElement !== quoteInputs.edge) quoteInputs.edge.value = String(state.edge);
    if (document.activeElement !== quoteInputs.size) quoteInputs.size.value = String(state.quoteSize);
    status.textContent = state.pulled ? "PULLED" : "Quoting";
    status.classList.toggle("pulled", state.pulled);
    queuedBadge.textContent = queued > 0 ? `${queued} queued` : "";
    queuedBadge.hidden = queued === 0;
  }

  return { update };
}
