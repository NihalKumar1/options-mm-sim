import { custom } from "../engine/spreads.js";

export const MAX_SAVED = 7;

function storageKey(seed) {
  return `optmm.savedSpreads.${seed}`;
}

function structureKey(legs) {
  return legs.map((leg) => `${leg.strike}:${leg.type}:${leg.ratio}`).sort().join("|");
}

function toSpreads(raw) {
  if (!Array.isArray(raw)) return [];
  const spreads = [];
  for (const entry of raw) {
    try {
      spreads.push(custom(entry.legs));
    } catch {
      continue;
    }
  }
  return spreads.slice(0, MAX_SAVED);
}

export function loadSaved(seed) {
  try {
    return toSpreads(JSON.parse(window.localStorage.getItem(storageKey(seed)) ?? "[]"));
  } catch {
    return [];
  }
}

function store(seed, spreads) {
  try {
    window.localStorage.setItem(storageKey(seed), JSON.stringify(spreads.map((s) => ({ legs: s.legs }))));
  } catch {
    return;
  }
}

export function saveSpread(seed, saved, spread) {
  const key = structureKey(spread.legs);
  const next = [spread, ...saved.filter((s) => structureKey(s.legs) !== key)].slice(0, MAX_SAVED);
  store(seed, next);
  return next;
}
