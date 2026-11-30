import { netByStrike } from "../engine/positions.js";
import { formatPrice, formatBid, formatSize, formatFixed } from "./format.js";

const CALL_COLUMNS = [
  { key: "thetaPerDay", label: "Θ", title: "Theta: points per trading day", kind: "greek", digits: 3 },
  { key: "gamma", label: "Γ", title: "Gamma: delta change per 1 point of F", kind: "greek", digits: 4 },
  { key: "volPts", label: "Vol", title: "Your vol at this strike, in vol points", kind: "greek", digits: 2 },
  { key: "delta", label: "Δ", title: "Delta per contract", kind: "greek", digits: 2 },
  { key: "bidSize", label: "BidQ", kind: "bidSize" },
  { key: "bid", label: "Bid", kind: "bid" },
  { key: "theo", label: "Theo", kind: "theo" },
  { key: "ask", label: "Ask", kind: "ask" },
  { key: "askSize", label: "AskQ", kind: "askSize" },
];

const PUT_COLUMNS = [
  { key: "bidSize", label: "BidQ", kind: "bidSize" },
  { key: "bid", label: "Bid", kind: "bid" },
  { key: "theo", label: "Theo", kind: "theo" },
  { key: "ask", label: "Ask", kind: "ask" },
  { key: "askSize", label: "AskQ", kind: "askSize" },
  { key: "delta", label: "Δ", title: "Delta per contract", kind: "greek", digits: 2 },
  { key: "vegaPerVolPt", label: "Vega", title: "Vega: points per 1 vol point", kind: "greek", digits: 2 },
];

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function headerCell(column) {
  const th = el("th", `col-${column.kind}`, column.label);
  if (column.title) th.title = column.title;
  return th;
}

function buildHead(thead) {
  const groups = el("tr", "group-row");
  const calls = el("th", "group calls", "CALLS");
  calls.colSpan = CALL_COLUMNS.length;
  const puts = el("th", "group puts", "PUTS");
  puts.colSpan = PUT_COLUMNS.length;
  groups.append(calls, el("th", "group"), el("th", "group"), puts);
  const labels = el("tr");
  for (const column of CALL_COLUMNS) labels.append(headerCell(column));
  const strike = el("th", "col-strike", "STRIKE");
  strike.title = "Right-click a strike to override its edge and size";
  const tpos = el("th", "col-tpos", "T Pos");
  tpos.title = "Net position at this strike: calls + puts";
  labels.append(strike, tpos);
  for (const column of PUT_COLUMNS) labels.append(headerCell(column));
  thead.append(groups, labels);
}

function sideCells(tr, columns, side) {
  const cells = {};
  for (const column of columns) {
    const td = el("td", `col-${column.kind} ${side}`);
    tr.append(td);
    cells[column.key] = td;
  }
  return cells;
}

export function createBoard(tableEl, strikes, { onStrikeMenu }) {
  tableEl.replaceChildren();
  const thead = el("thead");
  buildHead(thead);
  const tbody = el("tbody");
  const rows = strikes.map((strike) => {
    const tr = el("tr");
    const call = sideCells(tr, CALL_COLUMNS, "call");
    const strikeCell = el("td", "col-strike", String(strike));
    const tposCell = el("td", "col-tpos");
    tr.append(strikeCell, tposCell);
    const put = sideCells(tr, PUT_COLUMNS, "put");
    strikeCell.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      onStrikeMenu(strike, event.clientX, event.clientY);
    });
    tbody.append(tr);
    return { strike, tr, strikeCell, tposCell, call, put };
  });
  tableEl.append(thead, tbody);
  return { rows };
}

function setText(cell, text) {
  if (cell.textContent !== text) cell.textContent = text;
}

function setTitle(cell, title) {
  if (cell.title !== title) cell.title = title;
}

function cellText(column, quote, priceMode) {
  switch (column.kind) {
    case "greek": return formatFixed(quote[column.key], column.digits);
    case "bidSize": return formatSize(quote.bidSize);
    case "askSize": return formatSize(quote.askSize);
    case "bid": return formatBid(quote.bid, priceMode);
    case "ask": return formatPrice(quote.ask, priceMode);
    case "theo": return formatPrice(quote.theo, priceMode);
    default: return "";
  }
}

function isOn(column, quote) {
  if (column.kind === "bid" || column.kind === "bidSize") return quote.bidSize > 0;
  if (column.kind === "ask" || column.kind === "askSize") return quote.askSize > 0;
  return false;
}

function updateSide(cells, columns, quote, priceMode) {
  for (const column of columns) {
    const cell = cells[column.key];
    setText(cell, cellText(column, quote, priceMode));
    cell.classList.toggle("on", isOn(column, quote));
  }
}

function overrideTitle(strike, playerState) {
  const parts = [];
  if (playerState.edgeOverrides[strike] !== undefined) parts.push(`edge ${playerState.edgeOverrides[strike]}`);
  if (playerState.sizeOverrides[strike] !== undefined) parts.push(`size ${playerState.sizeOverrides[strike]}`);
  const base = "Right-click to override edge and size";
  return parts.length ? `Override: ${parts.join(", ")}. ${base}` : base;
}

export function updateBoard(board, quoteRows, { atmStrike, priceMode, positions, playerState }) {
  board.rows.forEach((view, i) => {
    const row = quoteRows[i];
    updateSide(view.call, CALL_COLUMNS, row.call, priceMode);
    updateSide(view.put, PUT_COLUMNS, row.put, priceMode);
    view.tr.classList.toggle("atm", view.strike === atmStrike);
    const overridden = playerState.edgeOverrides[view.strike] !== undefined || playerState.sizeOverrides[view.strike] !== undefined;
    view.strikeCell.classList.toggle("overridden", overridden);
    setTitle(view.strikeCell, overrideTitle(view.strike, playerState));
    const tpos = netByStrike(positions, view.strike);
    setText(view.tposCell, String(tpos.net));
    setTitle(view.tposCell, `Calls ${tpos.calls} · Puts ${tpos.puts}`);
  });
}
