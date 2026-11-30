import { black76, roundToTick } from "./pricing.js";
import { volDecimalAt, bump, slopePerSkewPt } from "./volcurve.js";

const TYPES = ["call", "put"];
const SIDES = ["buy", "sell"];
const TRADE_ACTIONS = ["hitCompetitor", "tradeFutures", "flattenDelta", "tradeCombo"];

export function isTradeAction(type) {
  return TRADE_ACTIONS.includes(type);
}

function requireFinite(name, value) {
  if (!Number.isFinite(value)) throw new Error(`${name} must be a finite number, got ${value}`);
}

function requireSize(name, value) {
  if (!Number.isInteger(value) || value < 0) throw new Error(`${name} must be a whole number of contracts >= 0, got ${value}`);
}

function requirePositiveSize(name, value) {
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a whole number of contracts > 0, got ${value}`);
}

function requireOneOf(name, value, allowed) {
  if (!allowed.includes(value)) throw new Error(`${name} must be one of ${allowed.join(", ")}, got ${value}`);
}

function requireTick(optionTick) {
  if (!Number.isFinite(optionTick) || optionTick <= 0) throw new Error(`optionTick must be positive, got ${optionTick}`);
}

function clampEdge(edge, optionTick) {
  return Math.max(edge, optionTick);
}

export function initPlayerState(scenario) {
  const openVol = scenario?.openVol;
  const start = scenario?.playerStart;
  if (!openVol) throw new Error("initPlayerState: scenario.openVol is missing");
  if (!start) throw new Error("initPlayerState: scenario.playerStart is missing");
  for (const field of ["atm", "skew", "curv"]) requireFinite(`openVol.${field}`, openVol[field]);
  requireFinite("playerStart.edge", start.edge);
  requireSize("playerStart.quoteSize", start.quoteSize);
  return {
    volParams: { atm: openVol.atm, skew: openVol.skew, curv: openVol.curv },
    edge: start.edge,
    edgeOverrides: {},
    quoteSize: start.quoteSize,
    sizeOverrides: {},
    pulled: false,
  };
}

function quoteOne(type, F, K, tYears, r, curvePts, volDecimal, edge, size, optionTick) {
  const { price, delta, gamma, vegaPerVolPt, thetaPerDay } = black76(type, F, K, tYears, r, volDecimal);
  const slope = slopePerSkewPt(type, F, K, tYears, r, curvePts);
  const greeks = { theo: price, delta, gamma, vegaPerVolPt, thetaPerDay, slopePerSkewPt: slope, volPts: volDecimal * 100 };
  if (size === 0) return { ...greeks, bid: null, ask: null, bidSize: 0, askSize: 0 };
  const rawBid = roundToTick(price - edge, optionTick, "down");
  const bid = rawBid > 0 ? rawBid : 0;
  const ask = roundToTick(price + edge, optionTick, "up");
  return { ...greeks, bid, ask, bidSize: bid > 0 ? size : 0, askSize: size };
}

export function quoteBoard(playerState, F, tYears, r, strikes, optionTick) {
  requireFinite("quoteBoard: F", F);
  requireFinite("quoteBoard: tYears", tYears);
  requireFinite("quoteBoard: r", r);
  requireTick(optionTick);
  if (!Array.isArray(strikes)) throw new Error("quoteBoard: strikes must be an array");
  const { volParams, edge, edgeOverrides, quoteSize, sizeOverrides, pulled } = playerState;
  return strikes.map((K) => {
    const strikeEdge = clampEdge(edgeOverrides[K] ?? edge, optionTick);
    const strikeSize = pulled ? 0 : sizeOverrides[K] ?? quoteSize;
    const volDecimal = volDecimalAt(volParams, K, F);
    const row = { strike: K };
    for (const type of TYPES) {
      row[type] = quoteOne(type, F, K, tYears, r, volParams, volDecimal, strikeEdge, strikeSize, optionTick);
    }
    return row;
  });
}

function withoutKey(obj, key) {
  const copy = { ...obj };
  delete copy[key];
  return copy;
}

export function applyAction(playerState, action, optionTick) {
  requireTick(optionTick);
  const payload = action?.payload ?? {};
  switch (action?.type) {
    case "bumpVol":
      return { ...playerState, volParams: bump(playerState.volParams, payload.field, payload.deltaPts) };
    case "setEdge":
      requireFinite("setEdge: edge", payload.edge);
      return { ...playerState, edge: clampEdge(payload.edge, optionTick) };
    case "setQuoteSize":
      requireSize("setQuoteSize: size", payload.size);
      return { ...playerState, quoteSize: payload.size };
    case "setStrikeOverride": {
      requireFinite("setStrikeOverride: strike", payload.strike);
      const next = { ...playerState };
      if (payload.edge !== undefined) {
        requireFinite("setStrikeOverride: edge", payload.edge);
        next.edgeOverrides = { ...playerState.edgeOverrides, [payload.strike]: clampEdge(payload.edge, optionTick) };
      }
      if (payload.size !== undefined) {
        requireSize("setStrikeOverride: size", payload.size);
        next.sizeOverrides = { ...playerState.sizeOverrides, [payload.strike]: payload.size };
      }
      return next;
    }
    case "clearStrikeOverride":
      requireFinite("clearStrikeOverride: strike", payload.strike);
      return {
        ...playerState,
        edgeOverrides: withoutKey(playerState.edgeOverrides, payload.strike),
        sizeOverrides: withoutKey(playerState.sizeOverrides, payload.strike),
      };
    case "pullAll":
      return { ...playerState, pulled: true };
    case "requote":
      return { ...playerState, pulled: false };
    case "hitCompetitor":
      requireFinite("hitCompetitor: strike", payload.strike);
      requireOneOf("hitCompetitor: type", payload.type, TYPES);
      requireOneOf("hitCompetitor: side", payload.side, SIDES);
      requirePositiveSize("hitCompetitor: size", payload.size);
      return playerState;
    case "tradeFutures":
      requireOneOf("tradeFutures: side", payload.side, SIDES);
      requirePositiveSize("tradeFutures: qty", payload.qty);
      return playerState;
    case "flattenDelta":
      return playerState;
    case "tradeCombo":
      requirePositiveSize("tradeCombo: comboId", payload.comboId);
      requireOneOf("tradeCombo: side", payload.side, SIDES);
      requirePositiveSize("tradeCombo: qty", payload.qty);
      return playerState;
    default:
      throw new Error(`applyAction: unknown action type ${action?.type}`);
  }
}
