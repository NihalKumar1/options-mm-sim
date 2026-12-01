import { comboAlert, spreadTheo, spreadGreeks, spreadSkewPerSkewPt } from "../engine/spreads.js";
import { formatPrice, formatFixed } from "./format.js";

const COLUMNS = [
  ["Spread", "A resting spread quote from another trader"],
  ["Theo", "Your theo for one spread"],
  ["Bid", "Left-click or right-click to sell the spread at this bid (your click sizes). Red when the bid is at or above your theo"],
  ["Ask", "Left-click or right-click to buy the spread at this ask (your click sizes). Blue when the ask is at or below your theo"],
  ["Size", "Contracts (spreads) available"],
  ["Δ", "Delta per spread, in contracts"],
  ["Vega", "Vega per spread: points per vol point"],
  ["Skew", "Skew exposure per spread: points per 1.0 skew point of steepening (the skew ▲ direction). Positive gains when put skew steepens"],
  ["TTL", "Steps left before the quote expires"],
];

const BEEP_HZ = 880;
const BEEP_SECONDS = 0.08;
const BEEP_GAIN = 0.03;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function toggle(label, checked, title) {
  const wrap = el("label", "combo-toggle");
  wrap.title = title;
  const input = el("input");
  input.type = "checkbox";
  input.checked = checked;
  wrap.append(input, ` ${label}`);
  return { wrap, input };
}

function entriesFrom(combos) {
  return combos.map((combo) => ({ key: `combo:${combo.id}`, spread: combo.spread, bid: combo.bid, ask: combo.ask, size: combo.size, ttl: String(combo.stepsLeft), combo }));
}

function tradable(cell, side, tr, onTrade) {
  cell.classList.add("tradable");
  cell.addEventListener("click", () => onTrade({ comboId: tr.entry.combo.id, side }, "left"));
  cell.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    onTrade({ comboId: tr.entry.combo.id, side }, "right");
  });
}

function buildRow(onTrade) {
  const tr = el("tr", "resting");
  const cells = {};
  for (const name of ["label", "theo", "bid", "ask", "size", "delta", "vega", "skew", "ttl"]) {
    cells[name] = el("td", `c-${name}`);
    tr.append(cells[name]);
  }
  tradable(cells.bid, "sell", tr, onTrade);
  tradable(cells.ask, "buy", tr, onTrade);
  tr.addEventListener("animationend", () => tr.classList.remove("alert-flash"));
  return { tr, cells };
}

function setText(cell, text) {
  if (cell.textContent !== text) cell.textContent = text;
}

function restartAnimation(node, className) {
  node.classList.remove(className);
  void node.offsetWidth;
  node.classList.add(className);
}

export function createComboPanel(root, { onTrade }) {
  root.replaceChildren();
  const head = el("div", "combo-head");
  const flash = toggle("Flash", true, "Flash a row when its market crosses your theo");
  const sound = toggle("Sound", false, "Beep when a market crosses your theo");
  head.append(flash.wrap, sound.wrap);
  const table = el("table", "combos mono");
  const thead = el("thead");
  const headRow = el("tr");
  for (const [label, hint] of COLUMNS) {
    const th = el("th", "", label);
    th.title = hint;
    headRow.append(th);
  }
  thead.append(headRow);
  const tbody = el("tbody");
  table.append(thead, tbody);
  const empty = el("p", "muted list-empty", "No resting combos right now.");
  root.append(head, table, empty);

  const views = new Map();
  let audio = null;

  function beep() {
    try {
      audio ??= new AudioContext();
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.frequency.value = BEEP_HZ;
      gain.gain.value = BEEP_GAIN;
      osc.connect(gain).connect(audio.destination);
      osc.start();
      osc.stop(audio.currentTime + BEEP_SECONDS);
    } catch {
      sound.input.checked = false;
    }
  }

  function updateRow(view, entry, rows, priceMode, skewShiftPtsByStrike) {
    const theo = spreadTheo(entry.spread, rows);
    const greeks = spreadGreeks(entry.spread, rows);
    const alert = comboAlert(entry, theo);
    const { cells, tr } = view;
    setText(cells.label, entry.spread.label);
    cells.label.title = `Resting quote #${entry.combo.id}`;
    setText(cells.theo, formatPrice(theo, priceMode));
    setText(cells.bid, formatPrice(entry.bid, priceMode));
    setText(cells.ask, formatPrice(entry.ask, priceMode));
    cells.bid.title = `Sell up to your click size at ${formatPrice(entry.bid, priceMode)} (${entry.size} left). Left-click or right-click.`;
    cells.ask.title = `Buy up to your click size at ${formatPrice(entry.ask, priceMode)} (${entry.size} left). Left-click or right-click.`;
    setText(cells.size, String(entry.size));
    setText(cells.delta, formatFixed(greeks.delta, 2));
    setText(cells.vega, formatFixed(greeks.vegaPerVolPt, 2));
    setText(cells.skew, formatFixed(spreadSkewPerSkewPt(entry.spread, rows, skewShiftPtsByStrike), 2));
    setText(cells.ttl, entry.ttl);
    cells.bid.classList.toggle("alert-red", alert.red);
    cells.ask.classList.toggle("alert-blue", alert.blue);
    const newlyLit = (alert.red && !view.alert?.red) || (alert.blue && !view.alert?.blue);
    view.alert = alert;
    return newlyLit;
  }

  function update({ combos, rows, priceMode, skewShiftPtsByStrike }) {
    const entries = entriesFrom(combos);
    const keys = new Set(entries.map((entry) => entry.key));
    for (const [key, view] of views) {
      if (!keys.has(key)) {
        view.tr.remove();
        views.delete(key);
      }
    }
    let lit = false;
    entries.forEach((entry, index) => {
      let view = views.get(entry.key);
      if (!view) {
        view = buildRow(onTrade);
        views.set(entry.key, view);
      }
      view.tr.entry = entry;
      if (tbody.children[index] !== view.tr) tbody.insertBefore(view.tr, tbody.children[index] ?? null);
      if (updateRow(view, entry, rows, priceMode, skewShiftPtsByStrike)) {
        lit = true;
        if (flash.input.checked) restartAnimation(view.tr, "alert-flash");
      }
    });
    if (lit && sound.input.checked) beep();
    empty.hidden = entries.length > 0;
  }

  function clear() {
    for (const view of views.values()) view.tr.remove();
    views.clear();
    empty.hidden = false;
  }

  return { update, clear };
}
