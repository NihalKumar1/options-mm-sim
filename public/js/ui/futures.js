import { futuresPrice } from "../engine/trading.js";
import { formatFixed } from "./format.js";
import { isTyping } from "./controls.js";

const DEFAULT_QTY = 10;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function parseQty(text) {
  const value = Number(text);
  return text.trim() !== "" && Number.isInteger(value) && value > 0 ? value : null;
}

export function createFuturesBox(root, { scenario, dispatch }) {
  const { underlying } = scenario;
  root.replaceChildren();
  const market = el("span", "futures-market");
  const qtyInput = el("input", "futures-qty");
  qtyInput.type = "number";
  qtyInput.min = "1";
  qtyInput.step = "1";
  qtyInput.value = String(DEFAULT_QTY);
  qtyInput.title = "Futures quantity in contracts";
  let qty = DEFAULT_QTY;
  qtyInput.addEventListener("change", () => {
    const parsed = parseQty(qtyInput.value);
    if (parsed !== null) qty = parsed;
    qtyInput.value = String(qty);
  });
  const qtyLabel = el("label", "futures-qty-label", "Qty ");
  qtyLabel.append(qtyInput);
  const buy = el("button", "buy", "Buy");
  const sell = el("button", "sell", "Sell");
  const flatten = el("button", "primary", "Flatten Δ");
  for (const btn of [buy, sell, flatten]) btn.type = "button";
  buy.title = "Buy futures at the ask (next step)";
  sell.title = "Sell futures at the bid (next step)";
  flatten.title = "Trade the futures that bring delta nearest to zero (F)";
  buy.addEventListener("click", () => dispatch({ type: "tradeFutures", payload: { side: "buy", qty } }));
  sell.addEventListener("click", () => dispatch({ type: "tradeFutures", payload: { side: "sell", qty } }));
  flatten.addEventListener("click", () => dispatch({ type: "flattenDelta" }));
  const row = el("div", "futures-row");
  row.append(qtyLabel, buy, sell, flatten);
  const position = el("span", "futures-position");
  const line = el("p", "futures-line mono");
  line.append(market, position);
  root.append(line, row);

  document.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return;
    if (event.key.toLowerCase() !== "f") return;
    event.preventDefault();
    if (!event.repeat) dispatch({ type: "flattenDelta" });
  });

  function update({ F, futuresPosition, deltaContracts }) {
    const bid = futuresPrice(F, "sell", underlying);
    const ask = futuresPrice(F, "buy", underlying);
    market.textContent = `${underlying.symbol} ${formatFixed(bid, 2)} / ${formatFixed(ask, 2)}`;
    position.textContent = ` · Pos ${futuresPosition} · Δ ${formatFixed(deltaContracts, 1)}`;
  }

  return { update };
}
