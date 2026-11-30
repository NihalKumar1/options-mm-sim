function el(tag, attrs = {}, text) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === "className") node.className = value;
    else node.setAttribute(key, value);
  }
  if (text !== undefined) node.textContent = text;
  return node;
}

function labelled(text, input) {
  const label = el("label", {}, text);
  label.append(input);
  return label;
}

export function createOverridePopover({ getState, dispatch, optionTick }) {
  const box = el("div", { className: "popover", role: "dialog", "aria-label": "Strike override" });
  box.hidden = true;
  const title = el("h3");
  const edge = el("input", { type: "number", step: String(optionTick), min: String(optionTick) });
  const size = el("input", { type: "number", step: "1", min: "0" });
  const error = el("p", { className: "popover-error" });
  const apply = el("button", { type: "button", className: "primary" }, "Apply");
  const clear = el("button", { type: "button" }, "Clear");
  const close = el("button", { type: "button" }, "Close");
  const buttons = el("div", { className: "button-row" });
  buttons.append(apply, clear, close);
  const hint = el("p", { className: "muted" }, "Blank uses the global value. Size 0 pulls this strike.");
  box.append(title, labelled("Edge ", edge), labelled("Size ", size), hint, error, buttons);
  document.body.append(box);

  let strike = null;

  function hide() {
    box.hidden = true;
    strike = null;
  }

  function open(K, x, y) {
    const state = getState();
    strike = K;
    title.textContent = `Strike ${K}`;
    edge.value = state.edgeOverrides[K] ?? "";
    size.value = state.sizeOverrides[K] ?? "";
    edge.placeholder = String(state.edge);
    size.placeholder = String(state.quoteSize);
    error.textContent = "";
    box.hidden = false;
    const left = Math.min(x, window.innerWidth - box.offsetWidth - 8);
    const top = Math.min(y, window.innerHeight - box.offsetHeight - 8);
    box.style.left = `${Math.max(8, left)}px`;
    box.style.top = `${Math.max(8, top)}px`;
    edge.focus();
  }

  function submit() {
    const payload = { strike };
    if (edge.value.trim() !== "") {
      const value = Number(edge.value);
      if (!Number.isFinite(value)) { error.textContent = "Edge must be a number."; return; }
      payload.edge = value;
    }
    if (size.value.trim() !== "") {
      const value = Number(size.value);
      if (!Number.isInteger(value) || value < 0) { error.textContent = "Size must be a whole number ≥ 0."; return; }
      payload.size = value;
    }
    dispatch({ type: "clearStrikeOverride", payload: { strike } });
    if (payload.edge !== undefined || payload.size !== undefined) dispatch({ type: "setStrikeOverride", payload });
    hide();
  }

  apply.addEventListener("click", submit);
  clear.addEventListener("click", () => {
    dispatch({ type: "clearStrikeOverride", payload: { strike } });
    hide();
  });
  close.addEventListener("click", hide);
  box.addEventListener("keydown", (event) => {
    if (event.key === "Enter") { event.preventDefault(); submit(); }
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); hide(); }
  });
  document.addEventListener("mousedown", (event) => {
    if (!box.hidden && !box.contains(event.target)) hide();
  });

  return { open, isOpen: () => !box.hidden };
}
