import { formatFixed } from "./format.js";

const MAX_ROWS = 40;

function cell(text, className) {
  const td = document.createElement("td");
  if (className) td.className = className;
  td.textContent = text;
  return td;
}

export function createOrdersList(root) {
  root.replaceChildren();
  const title = document.createElement("h2");
  title.textContent = "Incoming orders";
  const note = document.createElement("p");
  note.className = "muted orders-note";
  note.textContent = "Customer orders as they arrive (no fills yet).";
  const table = document.createElement("table");
  table.className = "orders mono";
  const head = document.createElement("thead");
  const headRow = document.createElement("tr");
  for (const label of ["Step", "Side", "Qty", "Order", "Limit"]) {
    const th = document.createElement("th");
    th.textContent = label;
    headRow.append(th);
  }
  head.append(headRow);
  const body = document.createElement("tbody");
  table.append(head, body);
  const empty = document.createElement("p");
  empty.className = "muted orders-empty";
  empty.textContent = "No orders yet.";
  root.append(title, note, table, empty);

  function push(orders) {
    for (const order of orders) {
      const tr = document.createElement("tr");
      tr.className = order.side;
      tr.append(
        cell(String(order.step)),
        cell(order.side === "buy" ? "BUY" : "SELL", "side"),
        cell(String(order.size)),
        cell(order.label, "label"),
        cell(formatFixed(order.limit, 2)),
      );
      body.prepend(tr);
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
