import { netByStrike } from "../engine/positions.js";
import { bookQuote, PRICE_EPS } from "../engine/matching.js";
import { formatPrice, formatBid, formatFixed } from "./format.js";

const BID_KINDS = ["bid"];
const ASK_KINDS = ["ask"];

const CALL_COLUMNS = [
  { key: "thetaPerDay", label: "Θ", title: "Theta: points per trading day", kind: "greek", digits: 3 },
  { key: "gamma", label: "Γ", title: "Gamma: delta change per 1 point of F", kind: "greek", digits: 4 },
  { key: "volPts", label: "Vol", title: "Your vol at this strike, in vol points", kind: "greek", digits: 2 },
  { key: "delta", label: "Δ", title: "Delta per contract", kind: "greek", digits: 2 },
  { key: "bid", label: "Bid", title: "Your bid: theo minus edge, rounded down to the tick. Dimmed italic = the competitor's better bid; click it to hit it", kind: "bid" },
  { key: "theo", label: "Theo", title: "Your theo from your vol curve. Click to add to the spread ticket", kind: "theo" },
  { key: "ask", label: "Ask", title: "Your ask: theo plus edge, rounded up to the tick. Dimmed italic = the competitor's better offer; click it to lift it", kind: "ask" },
];

const PUT_COLUMNS = [
  { key: "bid", label: "Bid", title: "Your bid: theo minus edge, rounded down to the tick. Dimmed italic = the competitor's better bid; click it to hit it", kind: "bid" },
  { key: "theo", label: "Theo", title: "Your theo from your vol curve. Click to add to the spread ticket", kind: "theo" },
  { key: "ask", label: "Ask", title: "Your ask: theo plus edge, rounded up to the tick. Dimmed italic = the competitor's better offer; click it to lift it", kind: "ask" },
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

function sideCells(tr, columns, type, strike, { onCompetitorClick, onTheoClick }) {
  const cells = {};
  const targets = { bid: null, ask: null };
  for (const column of columns) {
    const td = el("td", `col-${column.kind} ${type}`);
    const group = BID_KINDS.includes(column.kind) ? "bid" : ASK_KINDS.includes(column.kind) ? "ask" : null;
    if (group) {
      td.addEventListener("click", () => {
        if (targets[group]) onCompetitorClick(targets[group]);
      });
    }
    if (column.kind === "theo") {
      td.title = "Click to add this option to the spread ticket";
      td.addEventListener("click", () => onTheoClick({ strike, type }));
    }
    tr.append(td);
    cells[column.key] = td;
  }
  return { cells, targets };
}

export function createBoard(tableEl, strikes, { onStrikeMenu, onCompetitorClick, onTheoClick }) {
  tableEl.replaceChildren();
  const thead = el("thead");
  buildHead(thead);
  const tbody = el("tbody");
  const rows = strikes.map((strike) => {
    const tr = el("tr");
    const call = sideCells(tr, CALL_COLUMNS, "call", strike, { onCompetitorClick, onTheoClick });
    const strikeCell = el("td", "col-strike", String(strike));
    const tposCell = el("td", "col-tpos");
    tr.append(strikeCell, tposCell);
    const put = sideCells(tr, PUT_COLUMNS, "put", strike, { onCompetitorClick, onTheoClick });
    strikeCell.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      onStrikeMenu(strike, event.clientX, event.clientY);
    });
    tbody.append(tr);
    return { strike, tr, strikeCell, tposCell, call, put };
  });
  tableEl.append(thead, tbody);
  return { rows, tableEl, centeredAtm: null };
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
    case "bid": return formatBid(quote.bid, priceMode);
    case "ask": return formatPrice(quote.ask, priceMode);
    case "theo": return formatPrice(quote.theo, priceMode);
    default: return "";
  }
}

function isOn(column, quote) {
  if (BID_KINDS.includes(column.kind)) return quote.bidSize > 0;
  if (ASK_KINDS.includes(column.kind)) return quote.askSize > 0;
  return false;
}

function competitorBid(quote, comp) {
  if (!comp || !(comp.bidSize > 0) || !(comp.bid > 0)) return false;
  return quote.bidSize === 0 || comp.bid > quote.bid + PRICE_EPS;
}

function competitorAsk(quote, comp) {
  if (!comp || !(comp.askSize > 0)) return false;
  return quote.askSize === 0 || comp.ask < quote.ask - PRICE_EPS;
}

function yours(price, size, priceMode) {
  return size > 0 ? `${size} @ ${formatPrice(price, priceMode)}` : "none";
}

function compTitle(group, quote, comp, priceMode) {
  const bid = group === "bid";
  const theirs = `${bid ? comp.bidSize : comp.askSize} @ ${formatPrice(bid ? comp.bid : comp.ask, priceMode)}`;
  const mine = bid ? yours(quote.bid, quote.bidSize, priceMode) : yours(quote.ask, quote.askSize, priceMode);
  const verb = bid ? "sell to" : "buy from";
  return `Competitor ${bid ? "bid" : "ask"} ${theirs} (yours: ${mine}). Click to ${verb} the competitor.`;
}

function ownTitle(group, quote, priceMode) {
  const bid = group === "bid";
  return `Your ${bid ? "bid" : "ask"}: ${bid ? yours(quote.bid, quote.bidSize, priceMode) : yours(quote.ask, quote.askSize, priceMode)}`;
}

function centerAtm(board, atmStrike) {
  if (board.centeredAtm === atmStrike) return;
  const container = board.tableEl.parentElement;
  const view = board.rows.find((row) => row.strike === atmStrike);
  if (!container || !view || container.clientHeight === 0) return;
  const headHeight = board.tableEl.tHead?.offsetHeight ?? 0;
  const visible = container.clientHeight - headHeight;
  container.scrollTop = view.tr.offsetTop - headHeight - (visible - view.tr.offsetHeight) / 2;
  board.centeredAtm = atmStrike;
}

function compText(column, comp, priceMode) {
  switch (column.kind) {
    case "bid": return formatPrice(comp.bid, priceMode);
    case "ask": return formatPrice(comp.ask, priceMode);
    default: return "";
  }
}

function updateSide(side, columns, quote, priceMode, comp, strike, type) {
  const showBid = competitorBid(quote, comp);
  const showAsk = competitorAsk(quote, comp);
  side.targets.bid = showBid ? { strike, type, side: "sell", size: comp.bidSize } : null;
  side.targets.ask = showAsk ? { strike, type, side: "buy", size: comp.askSize } : null;
  for (const column of columns) {
    const cell = side.cells[column.key];
    const group = BID_KINDS.includes(column.kind) ? "bid" : ASK_KINDS.includes(column.kind) ? "ask" : null;
    const showComp = (group === "bid" && showBid) || (group === "ask" && showAsk);
    setText(cell, showComp ? compText(column, comp, priceMode) : cellText(column, quote, priceMode));
    cell.classList.toggle("on", !showComp && isOn(column, quote));
    cell.classList.toggle("comp", showComp);
    if (group) setTitle(cell, showComp ? compTitle(group, quote, comp, priceMode) : ownTitle(group, quote, priceMode));
  }
}

function overrideTitle(strike, playerState) {
  const parts = [];
  if (playerState.edgeOverrides[strike] !== undefined) parts.push(`edge ${playerState.edgeOverrides[strike]}`);
  if (playerState.sizeOverrides[strike] !== undefined) parts.push(`size ${playerState.sizeOverrides[strike]}`);
  const base = "Right-click to override edge and size";
  return parts.length ? `Override: ${parts.join(", ")}. ${base}` : base;
}

function isPicked(picked, strike, type) {
  return picked.some((cell) => cell.strike === strike && cell.type === type);
}

export function updateBoard(board, quoteRows, { atmStrike, priceMode, positions, playerState, competitorBook, picked = [] }) {
  board.rows.forEach((view, i) => {
    const row = quoteRows[i];
    const K = view.strike;
    updateSide(view.call, CALL_COLUMNS, row.call, priceMode, bookQuote(competitorBook, K, "call"), K, "call");
    updateSide(view.put, PUT_COLUMNS, row.put, priceMode, bookQuote(competitorBook, K, "put"), K, "put");
    view.call.cells.theo.classList.toggle("picked", isPicked(picked, K, "call"));
    view.put.cells.theo.classList.toggle("picked", isPicked(picked, K, "put"));
    view.tr.classList.toggle("atm", view.strike === atmStrike);
    const overridden = playerState.edgeOverrides[view.strike] !== undefined || playerState.sizeOverrides[view.strike] !== undefined;
    view.strikeCell.classList.toggle("overridden", overridden);
    setTitle(view.strikeCell, overrideTitle(view.strike, playerState));
    const tpos = netByStrike(positions, view.strike);
    setText(view.tposCell, String(tpos.net));
    setTitle(view.tposCell, `Calls ${tpos.calls} · Puts ${tpos.puts}`);
  });
  centerAtm(board, atmStrike);
}

export function recenterBoard(board) {
  board.centeredAtm = null;
}

function flash(cell, className) {
  cell.classList.remove("flash-buy", "flash-sell");
  void cell.offsetWidth;
  cell.classList.add(className);
}

export function flashFills(board, fills) {
  const byStrike = new Map(board.rows.map((view) => [view.strike, view]));
  for (const fill of fills) {
    if (fill.source === "tradeCombo") continue;
    for (const leg of fill.legs) {
      const view = byStrike.get(leg.strike);
      if (!view || (leg.type !== "call" && leg.type !== "put")) continue;
      const bought = (fill.playerSide === "buy") === (leg.ratio > 0);
      const atBid = fill.source === "hitCompetitor" ? !bought : bought;
      flash(view[leg.type].cells[atBid ? "bid" : "ask"], bought ? "flash-buy" : "flash-sell");
    }
  }
}
