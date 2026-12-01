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

function parseSize(text) {
  const value = Number(text);
  return text.trim() !== "" && Number.isInteger(value) && value >= 0 ? value : null;
}

export function isTyping(target) {
  return target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
}

function buildQuoteInputs(getState, dispatch, optionTick) {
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
  return { edgeLabel, sizeLabel, edge, size };
}

export function createControls(root, { scenario, getState, dispatch, onPriceModeChange, isPopoverOpen }) {
  const optionTick = scenario.options.optionTick;
  root.replaceChildren();

  const quoteInputs = buildQuoteInputs(getState, dispatch, optionTick);
  const pullBtn = el("button", { type: "button", className: "danger", title: "Pull every quote (Esc)" }, "Pull all");
  const requoteBtn = el("button", { type: "button", className: "primary", title: "Put your quotes back on" }, "Requote");
  const status = el("span", { className: "quote-status" });
  const queuedBadge = el("span", { className: "queued-badge", title: "Inputs apply at the next step" });
  pullBtn.addEventListener("click", () => dispatch({ type: "pullAll" }));
  requoteBtn.addEventListener("click", () => dispatch({ type: "requote" }));

  let priceMode = "decimal";
  const modeBtn = el("button", { type: "button", className: "mode-btn", title: "Show prices in decimals or eighths (display only)" });
  const syncMode = () => { modeBtn.textContent = priceMode === "decimal" ? "Decimal" : "Eighths"; };
  modeBtn.addEventListener("click", () => {
    priceMode = priceMode === "decimal" ? "eighths" : "decimal";
    syncMode();
    onPriceModeChange(priceMode);
  });
  syncMode();

  const inputsRow = el("div", { className: "quote-inputs" });
  inputsRow.append(quoteInputs.edgeLabel, quoteInputs.sizeLabel, modeBtn);
  const pullRow = el("div", { className: "button-row" });
  pullRow.append(pullBtn, requoteBtn, status, queuedBadge);
  root.append(inputsRow, pullRow);

  document.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key !== "Escape" || isPopoverOpen()) return;
    event.preventDefault();
    dispatch({ type: "pullAll" });
  });

  function update(state, { queued = 0 } = {}) {
    if (document.activeElement !== quoteInputs.edge) quoteInputs.edge.value = String(state.edge);
    if (document.activeElement !== quoteInputs.size) quoteInputs.size.value = String(state.quoteSize);
    status.textContent = state.pulled ? "PULLED" : "Quoting";
    status.classList.toggle("pulled", state.pulled);
    queuedBadge.textContent = queued > 0 ? `${queued} queued` : "";
    queuedBadge.hidden = queued === 0;
  }

  return { update };
}
