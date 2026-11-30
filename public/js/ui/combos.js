import { comboAlert, spreadTheo, spreadGreeks } from "../engine/spreads.js";
import { formatPrice, formatFixed } from "./format.js";

const COLUMNS = [
  ["Spread", "Click a row to load it into the spread ticket"],
  ["Theo", "Your theo for one spread"],
  ["Bid", "Red when the bid is at or above your theo"],
  ["Ask", "Blue when the ask is at or below your theo"],
  ["Size", "Contracts (spreads) available"],
  ["Δ", "Delta per spread, in contracts"],
  ["Vega", "Vega per spread: points per vol point"],
  ["TTL", "Steps left on a resting quote; 'cust' marks a recent customer order"],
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

function entriesFrom(combos, customerOrders) {
  const resting = combos.map((combo) => ({
    key: `combo:${combo.id}`, spread: combo.spread, bid: combo.bid, ask: combo.ask, size: combo.size, ttl: String(combo.stepsLeft), combo,
  }));
  const customer = [...customerOrders].reverse().map((order) => ({
    key: `order:${order.id}`,
    spread: { legs: order.legs, label: order.label },
    bid: order.side === "buy" ? order.limit : null,
    ask: order.side === "sell" ? order.limit : null,
    size: order.size,
    ttl: "cust",
    order,
  }));
  return [...resting, ...customer];
}

function buildRow(entry, onSelect) {
  const tr = el("tr", entry.combo ? "resting" : "customer");
  const cells = {};
  for (const name of ["label", "theo", "bid", "ask", "size", "delta", "vega", "ttl"]) {
    cells[name] = el("td", `c-${name}`);
    tr.append(cells[name]);
  }
  tr.addEventListener("click", () => onSelect(tr.entry));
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

export function createComboPanel(root, { onSelect }) {
  root.replaceChildren();
  const head = el("div", "combo-head");
  const title = el("h2", "", "Combos");
  const flash = toggle("Flash", true, "Flash a row when its market crosses your theo");
  const sound = toggle("Sound", false, "Beep when a market crosses your theo");
  head.append(title, flash.wrap, sound.wrap);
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
  const empty = el("p", "muted list-empty", "No resting combos or customer spreads right now.");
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

  function updateRow(view, entry, rows, priceMode, selectedKey) {
    const theo = spreadTheo(entry.spread, rows);
    const greeks = spreadGreeks(entry.spread, rows);
    const alert = comboAlert(entry, theo);
    const { cells, tr } = view;
    setText(cells.label, entry.spread.label);
    cells.label.title = entry.order ? `Customer ${entry.order.side} order, limit ${formatFixed(entry.order.limit, 2)}` : `Resting quote #${entry.combo.id}`;
    setText(cells.theo, formatPrice(theo, priceMode));
    setText(cells.bid, entry.bid === null ? "" : formatPrice(entry.bid, priceMode));
    setText(cells.ask, entry.ask === null ? "" : formatPrice(entry.ask, priceMode));
    setText(cells.size, String(entry.size));
    setText(cells.delta, formatFixed(greeks.delta, 2));
    setText(cells.vega, formatFixed(greeks.vegaPerVolPt, 2));
    setText(cells.ttl, entry.ttl);
    cells.bid.classList.toggle("alert-red", alert.red);
    cells.ask.classList.toggle("alert-blue", alert.blue);
    tr.classList.toggle("selected", entry.key === selectedKey);
    const newlyLit = (alert.red && !view.alert?.red) || (alert.blue && !view.alert?.blue);
    view.alert = alert;
    return newlyLit;
  }

  function update({ combos, customerOrders, rows, priceMode, selectedKey }) {
    const entries = entriesFrom(combos, customerOrders);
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
        view = buildRow(entry, onSelect);
        views.set(entry.key, view);
      }
      view.tr.entry = entry;
      if (tbody.children[index] !== view.tr) tbody.insertBefore(view.tr, tbody.children[index] ?? null);
      if (updateRow(view, entry, rows, priceMode, selectedKey)) {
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
