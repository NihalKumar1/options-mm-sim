import { formatFixed } from "./format.js";

const MAX_ROWS = 60;

function cell(text, className) {
  const td = document.createElement("td");
  if (className) td.className = className;
  td.textContent = text;
  if (className === "label") td.title = text;
  return td;
}

function sideText(side) {
  return side === "buy" ? "BUY" : "SELL";
}

function withText(event) {
  if (event.aggressor === "player") return event.counterparty === "resting" ? "You→Combo" : "You→Comp";
  return event.counterparty === "player" ? "You" : "Comp";
}

function tradeRow(event, timeOf) {
  const tr = document.createElement("tr");
  tr.className = event.aggressorSide;
  const mine = event.aggressor === "player" || event.counterparty === "player";
  tr.classList.toggle("mine", mine);
  tr.classList.toggle("spread", event.kind === "spread");
  tr.append(
    cell(timeOf(event.step)),
    cell(event.label, "label"),
    cell(sideText(event.aggressorSide), "side"),
    cell(String(event.qty)),
    cell(formatFixed(event.price, 2)),
    cell(withText(event), "who"),
  );
  return tr;
}

function noTradeRow(event, timeOf) {
  const { order } = event;
  const tr = document.createElement("tr");
  tr.className = "none";
  tr.classList.toggle("spread", order.kind === "spread");
  tr.title = `No one crossed this ${order.side} order's limit of ${formatFixed(order.limit, 2)}`;
  tr.append(
    cell(timeOf(event.step)),
    cell(order.label, "label"),
    cell(sideText(order.side), "side"),
    cell(String(order.size)),
    cell(formatFixed(order.limit, 2)),
    cell("no trade", "who"),
  );
  return tr;
}

export function createTicker(root, { timeOf }) {
  root.replaceChildren();
  const title = document.createElement("h2");
  title.textContent = "Market trades";
  const table = document.createElement("table");
  table.className = "ticker mono";
  const head = document.createElement("thead");
  const headRow = document.createElement("tr");
  for (const label of ["Time", "Order", "Side", "Qty", "Price", "With"]) {
    const th = document.createElement("th");
    th.textContent = label;
    headRow.append(th);
  }
  head.append(headRow);
  const body = document.createElement("tbody");
  table.append(head, body);
  const empty = document.createElement("p");
  empty.className = "muted list-empty";
  empty.textContent = "No orders yet.";
  root.append(title, table, empty);

  function push(events) {
    for (const event of events) {
      if (event.type === "marketTrade") body.prepend(tradeRow(event, timeOf));
      else if (event.type === "noTrade") body.prepend(noTradeRow(event, timeOf));
    }
    while (body.rows.length > MAX_ROWS) body.deleteRow(body.rows.length - 1);
    empty.hidden = body.rows.length > 0;
  }

  function clear() {
    body.replaceChildren();
    empty.hidden = false;
  }

  return { push, clear };
}
