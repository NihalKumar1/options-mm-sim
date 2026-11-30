import { formatFixed, formatDollars } from "./format.js";

const MAX_ROWS = 60;

function cell(text, className) {
  const td = document.createElement("td");
  if (className) td.className = className;
  td.textContent = text;
  if (className === "label") td.title = text;
  return td;
}

const SOURCE_TITLES = {
  customer: "A customer order traded on your quote",
  hitCompetitor: "You traded on the competitor's quote",
  futures: "Futures hedge",
  flattenDelta: "Flatten Δ futures hedge",
  tradeCombo: "You traded a resting combo quote",
};

function fillRow(fill, timeOf) {
  const tr = document.createElement("tr");
  tr.className = fill.playerSide;
  tr.title = SOURCE_TITLES[fill.source] ?? "";
  const edge = cell(formatDollars(fill.edgeDollars), "edge");
  edge.classList.toggle("neg", fill.edgeDollars < 0);
  tr.append(
    cell(timeOf(fill.step)),
    cell(fill.label, "label"),
    cell(fill.playerSide === "buy" ? "BUY" : "SELL", "side"),
    cell(String(fill.qty)),
    cell(formatFixed(fill.price, 2)),
    cell(formatFixed(fill.theo, 2)),
    edge,
  );
  return tr;
}

export function createTradeList(root, { timeOf }) {
  root.replaceChildren();
  const title = document.createElement("h2");
  title.textContent = "Your trades";
  const summary = document.createElement("p");
  summary.className = "muted trades-summary mono";
  const notice = document.createElement("p");
  notice.className = "trades-notice";
  notice.hidden = true;
  const table = document.createElement("table");
  table.className = "trades mono";
  const head = document.createElement("thead");
  const headRow = document.createElement("tr");
  const labels = [["Time"], ["Instr"], ["Side"], ["Qty"], ["Price"], ["Theo", "Your theo at the fill"], ["Edge", "Edge captured vs your theo, in $"]];
  for (const [label, hint] of labels) {
    const th = document.createElement("th");
    th.textContent = label;
    if (hint) th.title = hint;
    headRow.append(th);
  }
  head.append(headRow);
  const body = document.createElement("tbody");
  table.append(head, body);
  root.append(title, summary, notice, table);

  let count = 0;
  let edgeTotal = 0;

  function renderSummary() {
    summary.textContent = count === 0 ? "No trades yet." : `${count} trades · edge ${formatDollars(edgeTotal)}`;
  }

  function push(fills) {
    if (fills.length > 0) notice.hidden = true;
    for (const fill of fills) {
      body.prepend(fillRow(fill, timeOf));
      count += 1;
      edgeTotal += fill.edgeDollars;
    }
    while (body.rows.length > MAX_ROWS) body.deleteRow(body.rows.length - 1);
    renderSummary();
  }

  function notify(rejections) {
    if (rejections.length === 0) return;
    notice.textContent = rejections.map((r) => r.reason).join(" · ");
    notice.hidden = false;
  }

  function clear() {
    body.replaceChildren();
    count = 0;
    edgeTotal = 0;
    notice.hidden = true;
    renderSummary();
  }

  renderSummary();
  return { push, notify, clear };
}
