import { PRICE_EPS } from "./matching.js";

const TYPES = ["call", "put"];
const MAX_CELLS = 3;
const GREEK_KEYS = ["delta", "gamma", "vegaPerVolPt", "thetaPerDay", "slopePerSkewPt"];

function letter(type) {
  return type === "call" ? "C" : "P";
}

function signed(ratio) {
  return ratio > 0 ? `+${ratio}` : `−${Math.abs(ratio)}`;
}

function requireLegs(legs) {
  if (!Array.isArray(legs) || legs.length === 0) throw new Error("spread legs must be a non-empty array");
  const seen = new Set();
  for (const leg of legs) {
    if (!TYPES.includes(leg?.type)) throw new Error(`spread leg type must be call or put, got ${leg?.type}`);
    if (!Number.isFinite(leg.strike)) throw new Error(`spread leg strike must be finite, got ${leg.strike}`);
    if (!Number.isInteger(leg.ratio) || leg.ratio === 0) throw new Error(`spread leg ratio must be a non-zero whole number, got ${leg.ratio}`);
    const key = `${leg.strike}:${leg.type}`;
    if (seen.has(key)) throw new Error(`spread has two legs at ${key}`);
    seen.add(key);
  }
}

function verticalLabel(legs) {
  const plus = legs.find((leg) => leg.ratio === 1);
  const minus = legs.find((leg) => leg.ratio === -1);
  if (!plus || !minus) return null;
  const debit = plus.type === "call" ? plus.strike < minus.strike : plus.strike > minus.strike;
  if (!debit) return null;
  const [lo, hi] = [Math.min(plus.strike, minus.strike), Math.max(plus.strike, minus.strike)];
  return `${letter(plus.type)} ${lo}/${hi} vert`;
}

function mixedLabel(legs) {
  const call = legs.find((leg) => leg.type === "call");
  const put = legs.find((leg) => leg.type === "put");
  if (call.ratio === 1 && put.ratio === 1 && call.strike === put.strike) return `${call.strike} straddle`;
  if (call.ratio === 1 && put.ratio === 1 && put.strike < call.strike) return `${put.strike}/${call.strike} strangle`;
  if (call.ratio === 1 && put.ratio === -1 && put.strike < call.strike) return `RR ${put.strike}P/${call.strike}C`;
  return null;
}

function flyLabel(legs) {
  if (legs.some((leg) => leg.type !== legs[0].type)) return null;
  const [lo, mid, hi] = [...legs].sort((a, b) => a.strike - b.strike);
  if (lo.ratio !== 1 || mid.ratio !== -2 || hi.ratio !== 1) return null;
  if (Math.abs((mid.strike - lo.strike) - (hi.strike - mid.strike)) > PRICE_EPS) return null;
  return `${letter(lo.type)} ${lo.strike}/${mid.strike}/${hi.strike} fly`;
}

function knownLabel(legs) {
  if (legs.length === 1 && legs[0].ratio === 1) return `${letter(legs[0].type)} ${legs[0].strike}`;
  if (legs.length === 2) return legs[0].type === legs[1].type ? verticalLabel(legs) : mixedLabel(legs);
  if (legs.length === 3) return flyLabel(legs);
  return null;
}

export function spreadLabel(spread) {
  requireLegs(spread?.legs);
  return knownLabel(spread.legs) ?? spread.legs.map((leg) => `${signed(leg.ratio)} ${letter(leg.type)}${leg.strike}`).join(" ");
}

export function custom(legs) {
  requireLegs(legs);
  const copy = legs.map(({ strike, type, ratio }) => ({ strike, type, ratio }));
  return { legs: copy, label: spreadLabel({ legs: copy }) };
}

export function single(type, K) {
  return custom([{ strike: K, type, ratio: 1 }]);
}

export function vertical(type, K1, K2) {
  return custom([{ strike: K1, type, ratio: 1 }, { strike: K2, type, ratio: -1 }]);
}

export function butterfly(type, K1, K2, K3) {
  return custom([{ strike: K1, type, ratio: 1 }, { strike: K2, type, ratio: -2 }, { strike: K3, type, ratio: 1 }]);
}

export function riskReversal(Kput, Kcall) {
  return custom([{ strike: Kcall, type: "call", ratio: 1 }, { strike: Kput, type: "put", ratio: -1 }]);
}

export function straddle(K) {
  return custom([{ strike: K, type: "call", ratio: 1 }, { strike: K, type: "put", ratio: 1 }]);
}

export function strangle(Kput, Kcall) {
  return custom([{ strike: Kput, type: "put", ratio: 1 }, { strike: Kcall, type: "call", ratio: 1 }]);
}

function legQuotes(spread, rows) {
  requireLegs(spread?.legs);
  const byStrike = new Map(rows.map((row) => [row.strike, row]));
  return spread.legs.map((leg) => {
    const row = byStrike.get(leg.strike);
    if (!row) throw new Error(`no board row for a spread leg at strike ${leg.strike}`);
    return { ratio: leg.ratio, quote: row[leg.type] };
  });
}

export function spreadTheo(spread, rows) {
  return legQuotes(spread, rows).reduce((sum, { ratio, quote }) => sum + ratio * quote.theo, 0);
}

export function spreadGreeks(spread, rows) {
  const greeks = Object.fromEntries(GREEK_KEYS.map((key) => [key, 0]));
  for (const { ratio, quote } of legQuotes(spread, rows)) {
    for (const key of GREEK_KEYS) greeks[key] += ratio * quote[key];
  }
  return greeks;
}

function isPrice(x) {
  return x !== null && x !== undefined && Number.isFinite(x);
}

export function comboAlert({ bid, ask }, theo) {
  return {
    red: isPrice(bid) && bid >= theo - PRICE_EPS,
    blue: isPrice(ask) && ask <= theo + PRICE_EPS,
  };
}

function sameCell(a, b) {
  return a.strike === b.strike && a.type === b.type;
}

export function toggleCell(cells, cell) {
  if (cells.some((c) => sameCell(c, cell))) return cells.filter((c) => !sameCell(c, cell));
  if (cells.length >= MAX_CELLS) return [{ strike: cell.strike, type: cell.type }];
  return [...cells, { strike: cell.strike, type: cell.type }];
}

function sameTypeStructure(cells) {
  const type = cells[0].type;
  const strikes = cells.map((c) => c.strike).sort((a, b) => a - b);
  if (strikes.length === 2) return type === "call" ? vertical(type, strikes[0], strikes[1]) : vertical(type, strikes[1], strikes[0]);
  return butterfly(type, strikes[0], strikes[1], strikes[2]);
}

function plusOneEach(cells) {
  return custom(cells.map((c) => ({ strike: c.strike, type: c.type, ratio: 1 })));
}

function mixedPair(cells) {
  const call = cells.find((c) => c.type === "call");
  const put = cells.find((c) => c.type === "put");
  if (call.strike === put.strike) return straddle(call.strike);
  if (put.strike < call.strike) return strangle(put.strike, call.strike);
  return plusOneEach(cells);
}

export function structureFromCells(cells) {
  if (cells.length === 0) return null;
  if (cells.length === 1) return single(cells[0].type, cells[0].strike);
  if (cells.length > MAX_CELLS) throw new Error(`structureFromCells: at most ${MAX_CELLS} cells, got ${cells.length}`);
  if (cells.every((c) => c.type === cells[0].type)) return sameTypeStructure(cells);
  return cells.length === 2 ? mixedPair(cells) : plusOneEach(cells);
}
