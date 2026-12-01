import { toEighths } from "../engine/pricing.js";

function fixed(x, digits) {
  const text = x.toFixed(digits);
  return Number(text) === 0 ? (0).toFixed(digits) : text;
}

export function formatPrice(x, priceMode) {
  if (x === null || x === undefined) return "";
  return priceMode === "eighths" ? toEighths(x) : fixed(x, 2);
}

export function formatBid(bid, priceMode) {
  if (bid === null || bid === undefined) return "";
  if (bid <= 0) return "—";
  return formatPrice(bid, priceMode);
}

export function formatSize(size) {
  return size > 0 ? String(size) : "";
}

export function formatFixed(x, digits) {
  return fixed(x, digits);
}

export function formatSigned(x, digits) {
  const text = fixed(x, digits);
  return Number(text) > 0 ? `+${text}` : text;
}

export function formatDollars(x) {
  const rounded = Math.round(x);
  const abs = Math.abs(rounded).toLocaleString("en-US");
  if (rounded < 0) return `−$${abs}`;
  return `$${abs}`;
}

export function formatSignedDollars(x) {
  const text = formatDollars(x);
  return Math.round(x) > 0 ? `+${text}` : text;
}
