import { custom, spreadTheo, spreadGreeks, toggleCell, structureFromCells } from "../engine/spreads.js";
import { formatPrice, formatFixed } from "./format.js";
import { loadSaved, saveSpread } from "./saved.js";

const DEFAULT_QTY = 10;
const EMPTY_HINT = "Click theo cells on the board (1 = single, 2 = vertical, 3 = fly) or a combo row.";

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(text, className, title) {
  const btn = el("button", className, text);
  btn.type = "button";
  if (title) btn.title = title;
  return btn;
}

function select(options, value) {
  const node = el("select");
  for (const option of options) {
    const opt = el("option", "", String(option));
    opt.value = String(option);
    node.append(opt);
  }
  node.value = String(value);
  return node;
}

function parseWhole(text, { allowNegative }) {
  const value = Number(text);
  if (text.trim() === "" || !Number.isInteger(value) || value === 0) return null;
  return allowNegative || value > 0 ? value : null;
}

export function createTicket(root, { seed, strikes, dispatch, onChange }) {
  let cells = [];
  let legs = [];
  let comboId = null;
  let sourceKey = null;
  let side = "buy";
  let qty = DEFAULT_QTY;
  let saved = loadSaved(seed);

  root.replaceChildren();
  const title = el("h2", "", "Spread ticket");
  const legTable = el("table", "ticket-legs mono");
  const legHead = el("thead");
  const legHeadRow = el("tr");
  for (const label of ["Strike", "Type", "Ratio", ""]) legHeadRow.append(el("th", "", label));
  legHead.append(legHeadRow);
  const legBody = el("tbody");
  legTable.append(legHead, legBody);
  const summary = el("p", "ticket-summary mono");
  summary.title = "Per 1 spread at your vol: theo in points, Δ in contracts, Vega in points per vol point";

  const buyBtn = button("Buy", "buy", "Buy the spread at the combo's ask");
  const sellBtn = button("Sell", "sell", "Sell the spread at the combo's bid");
  const qtyInput = el("input", "ticket-qty");
  Object.assign(qtyInput, { type: "number", min: "1", step: "1", value: String(qty), title: "Quantity in spreads" });
  const qtyLabel = el("label", "ticket-label", "Qty ");
  qtyLabel.append(qtyInput);
  const price = el("span", "ticket-price mono");
  price.title = "The resting combo's price for this side";
  const tradeBtn = button("Trade", "primary", "Trade the loaded resting combo (next step)");
  const tradeRow = el("div", "button-row ticket-row");
  tradeRow.append(buyBtn, sellBtn, qtyLabel, price, tradeBtn);

  const clearBtn = button("Clear", "", "Empty the ticket");
  const saveBtn = button("Save", "", "Save this structure as a quick button (last 7, kept for this seed)");
  const editRow = el("div", "button-row ticket-row");
  editRow.append(clearBtn, saveBtn);
  const hint = el("p", "muted ticket-hint");
  const savedRow = el("div", "saved-spreads");
  root.append(title, legTable, summary, tradeRow, editRow, hint, savedRow);

  function currentSpread() {
    if (legs.length === 0) return { spread: null, error: null };
    try {
      return { spread: custom(legs), error: null };
    } catch (error) {
      return { spread: null, error: error.message };
    }
  }

  function changed() {
    renderLegs();
    onChange();
  }

  function setLegs(nextLegs, { nextCells = [], nextComboId = null, nextSourceKey = null } = {}) {
    legs = nextLegs.map(({ strike, type, ratio }) => ({ strike, type, ratio }));
    cells = nextCells;
    comboId = nextComboId;
    sourceKey = nextSourceKey;
    changed();
  }

  function editLeg(index, patch) {
    setLegs(legs.map((leg, i) => (i === index ? { ...leg, ...patch } : leg)));
  }

  function legRow(leg, index) {
    const tr = el("tr");
    const strike = select(strikes, leg.strike);
    strike.addEventListener("change", () => editLeg(index, { strike: Number(strike.value) }));
    const type = select(["call", "put"], leg.type);
    type.addEventListener("change", () => editLeg(index, { type: type.value }));
    const ratio = el("input", "ticket-ratio");
    Object.assign(ratio, { type: "number", step: "1", value: String(leg.ratio), title: "Ratio: + buys this leg, − sells it" });
    ratio.addEventListener("change", () => {
      const parsed = parseWhole(ratio.value, { allowNegative: true });
      if (parsed === null) ratio.value = String(leg.ratio);
      else editLeg(index, { ratio: parsed });
    });
    const remove = button("✕", "ticket-remove", "Remove this leg");
    remove.setAttribute("aria-label", "Remove this leg");
    remove.addEventListener("click", () => setLegs(legs.filter((_, i) => i !== index)));
    for (const node of [strike, type, ratio, remove]) {
      const td = el("td");
      td.append(node);
      tr.append(td);
    }
    return tr;
  }

  function renderLegs() {
    legBody.replaceChildren(...legs.map(legRow));
    legTable.hidden = legs.length === 0;
  }

  function renderSaved() {
    savedRow.replaceChildren(...saved.map((spread) => {
      const btn = button(spread.label, "saved-btn", "Load this saved structure");
      btn.addEventListener("click", () => setLegs(spread.legs));
      return btn;
    }));
  }

  function setSide(next) {
    side = next;
    onChange();
  }

  buyBtn.addEventListener("click", () => setSide("buy"));
  sellBtn.addEventListener("click", () => setSide("sell"));
  qtyInput.addEventListener("change", () => {
    const parsed = parseWhole(qtyInput.value, { allowNegative: false });
    if (parsed !== null) qty = parsed;
    qtyInput.value = String(qty);
    onChange();
  });
  tradeBtn.addEventListener("click", () => {
    if (comboId !== null) dispatch({ type: "tradeCombo", payload: { comboId, side, qty } });
  });
  clearBtn.addEventListener("click", () => setLegs([]));
  saveBtn.addEventListener("click", () => {
    const { spread } = currentSpread();
    if (!spread) return;
    saved = saveSpread(seed, saved, spread);
    renderSaved();
  });

  function toggle(cell) {
    const nextCells = toggleCell(cells, cell);
    setLegs(structureFromCells(nextCells)?.legs ?? [], { nextCells });
  }

  function loadCombo(combo) {
    qty = combo.size;
    qtyInput.value = String(qty);
    setLegs(combo.spread.legs, { nextComboId: combo.id, nextSourceKey: `combo:${combo.id}` });
  }

  function loadStructure(spread, key = null) {
    setLegs(spread.legs, { nextSourceKey: key });
  }

  function tradeHint(combo) {
    if (comboId === null) return legs.length === 0 ? EMPTY_HINT : "Load a resting combo from the panel to trade it.";
    if (!combo) return "That combo quote is gone (expired or fully traded).";
    return `${side === "buy" ? "Buys" : "Sells"} up to ${qty} from resting quote #${combo.id} (${combo.size} left) at the next step.`;
  }

  function update({ rows, combos, priceMode, finished }) {
    const { spread, error } = currentSpread();
    if (spread) {
      const greeks = spreadGreeks(spread, rows);
      summary.textContent = `${spread.label} · theo ${formatPrice(spreadTheo(spread, rows), priceMode)} · Δ ${formatFixed(greeks.delta, 2)} · Vega ${formatFixed(greeks.vegaPerVolPt, 2)}`;
    } else {
      summary.textContent = error ? `Invalid legs: ${error}` : "";
    }
    summary.classList.toggle("ticket-error", Boolean(error));
    const combo = comboId === null ? undefined : combos.find((c) => c.id === comboId);
    price.textContent = combo ? `@ ${formatPrice(side === "buy" ? combo.ask : combo.bid, priceMode)}` : "@ —";
    tradeBtn.disabled = !combo || finished;
    saveBtn.disabled = !spread;
    buyBtn.classList.toggle("active", side === "buy");
    sellBtn.classList.toggle("active", side === "sell");
    hint.textContent = tradeHint(combo);
  }

  renderLegs();
  renderSaved();

  return {
    toggleCell: toggle,
    loadCombo,
    loadStructure,
    clear: () => setLegs([]),
    update,
    pickedCells: () => cells,
    selectedKey: () => sourceKey,
  };
}
