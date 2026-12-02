import { futuresPrice } from "../engine/trading.js";
import { formatFixed } from "./format.js";

const FUTURES_LOT = 10;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createFuturesBox(root, { scenario, dispatch }) {
  const { underlying } = scenario;
  root.replaceChildren();
  const market = el("span", "futures-market");
  const buy = el("button", "buy", `Buy ${FUTURES_LOT}`);
  const sell = el("button", "sell", `Sell ${FUTURES_LOT}`);
  for (const btn of [buy, sell]) btn.type = "button";
  buy.title = `Buy ${FUTURES_LOT} futures at the ask (next step)`;
  sell.title = `Sell ${FUTURES_LOT} futures at the bid (next step)`;
  buy.addEventListener("click", () => dispatch({ type: "tradeFutures", payload: { side: "buy", qty: FUTURES_LOT } }));
  sell.addEventListener("click", () => dispatch({ type: "tradeFutures", payload: { side: "sell", qty: FUTURES_LOT } }));
  const row = el("div", "futures-row");
  row.append(buy, sell);
  const position = el("span", "futures-position");
  const line = el("p", "futures-line mono");
  line.append(market, position);
  root.append(line, row);

  function update({ F, futuresPosition, deltaContracts }) {
    const bid = futuresPrice(F, "sell", underlying);
    const ask = futuresPrice(F, "buy", underlying);
    market.textContent = `${underlying.symbol} ${formatFixed(bid, 2)} / ${formatFixed(ask, 2)}`;
    position.textContent = ` · Pos ${futuresPosition} · Δ ${formatFixed(deltaContracts, 1)}`;
  }

  return { update };
}
