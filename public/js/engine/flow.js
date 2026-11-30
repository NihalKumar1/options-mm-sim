import { roundToTick } from "./pricing.js";
import { regimeAt, tYearsAt, trueQuote } from "./market.js";
import { single, vertical, butterfly, riskReversal, straddle, strangle } from "./spreads.js";

const MAX_SPREAD_WIDTH_STRIKES = 2;

function otmType(K, F) {
  return K >= F ? "call" : "put";
}

function marketAt(scenario, F, trueVol, step) {
  return { F: F[step], tYears: tYearsAt(scenario, step), r: scenario.time.rate, curvePts: trueVol[step] };
}

function strikeWeights(strikes, market, width) {
  return strikes.map((K) => {
    const delta = trueQuote("call", market.F, K, market.tYears, market.r, market.curvePts).delta;
    return Math.exp(-((delta - 0.5) ** 2) / (2 * width * width));
  });
}

function legTheo(leg, market) {
  return trueQuote(leg.type, market.F, leg.strike, market.tYears, market.r, market.curvePts).price;
}

export function packageTheo(legs, market) {
  return legs.reduce((sum, leg) => sum + leg.ratio * legTheo(leg, market), 0);
}

const STRUCTURES = {
  vertical(i, w, strikes, F) {
    const type = otmType(strikes[i], F);
    const j = type === "call" ? i + w : i - w;
    if (j < 0 || j >= strikes.length) return null;
    return vertical(type, strikes[i], strikes[j]);
  },
  butterfly(i, w, strikes, F) {
    if (i - w < 0 || i + w >= strikes.length) return null;
    return butterfly(otmType(strikes[i], F), strikes[i - w], strikes[i], strikes[i + w]);
  },
  riskReversal(i, w, strikes) {
    if (i - w < 0 || i + w >= strikes.length) return null;
    return riskReversal(strikes[i - w], strikes[i + w]);
  },
  straddle(i, w, strikes) {
    return straddle(strikes[i]);
  },
  strangle(i, w, strikes) {
    if (i - w < 0 || i + w >= strikes.length) return null;
    return strangle(strikes[i - w], strikes[i + w]);
  },
};

function drawSpread(kind, strikes, weights, market, rng) {
  const width = rng.int(1, MAX_SPREAD_WIDTH_STRIKES);
  const candidates = [];
  const candidateWeights = [];
  strikes.forEach((_, i) => {
    const structure = STRUCTURES[kind](i, width, strikes, market.F);
    if (structure) {
      candidates.push(structure);
      candidateWeights.push(weights[i]);
    }
  });
  if (candidates.length === 0) throw new Error(`no strikes fit a ${kind} of width ${width}`);
  return rng.weightedChoice(candidates, candidateWeights);
}

function drawSingle(strikes, weights, market, otmShare, rng) {
  const K = rng.weightedChoice(strikes, weights);
  const otm = rng.uniform() < otmShare;
  const type = (K >= market.F) === otm ? "call" : "put";
  return single(type, K);
}

function drawKind(spreadTypes, rng) {
  return spreadTypes[rng.int(0, spreadTypes.length - 1)];
}

export function buildOrders(scenario, F, trueVol, strikes, rng) {
  const flow = scenario.flow;
  const orders = new Map();
  let nextId = 1;
  for (let s = 1; s <= scenario.time.numSteps; s++) {
    const count = rng.poisson(regimeAt(flow.ordersPerStep, s).rate);
    if (count === 0) continue;
    const market = marketAt(scenario, F, trueVol, s);
    const weights = strikeWeights(strikes, market, flow.strikeWeighting.width);
    const list = [];
    for (let n = 0; n < count; n++) {
      const informed = rng.uniform() < flow.informedShare;
      const isSpread = rng.uniform() < flow.spreadShare;
      const side = rng.uniform() < 0.5 ? "buy" : "sell";
      const size = rng.int(flow.sizeDist.min, flow.sizeDist.max);
      const noiseAggression = rng.uniform() * flow.noiseAggression;
      const aggression = informed ? flow.informedAggression : noiseAggression;
      const { legs, label } = isSpread
        ? drawSpread(drawKind(flow.spreadTypes, rng), strikes, weights, market, rng)
        : drawSingle(strikes, weights, market, flow.otmShare, rng);
      const rawLimit = packageTheo(legs, market) + (side === "buy" ? aggression : -aggression);
      const limit = isSpread ? rawLimit : Math.max(rawLimit, scenario.options.optionTick);
      list.push({ step: s, id: nextId++, kind: isSpread ? "spread" : "option", legs, side, size, limit, label });
    }
    orders.set(s, list);
  }
  return orders;
}

export function buildRestingCombos(scenario, F, trueVol, strikes, rng) {
  const { restingCombos, flow, options } = scenario;
  const combos = new Map();
  let nextId = 1;
  for (let s = 1; s <= scenario.time.numSteps; s++) {
    const count = rng.poisson(restingCombos.perStep);
    if (count === 0) continue;
    const market = marketAt(scenario, F, trueVol, s);
    const weights = strikeWeights(strikes, market, flow.strikeWeighting.width);
    const list = [];
    for (let n = 0; n < count; n++) {
      const spread = drawSpread(drawKind(flow.spreadTypes, rng), strikes, weights, market, rng);
      const [lo, hi] = restingCombos.halfWidth;
      const halfWidth = lo + rng.uniform() * (hi - lo);
      const theo = packageTheo(spread.legs, market);
      list.push({
        id: nextId++,
        spread,
        bid: roundToTick(theo - halfWidth, options.optionTick, "down"),
        ask: roundToTick(theo + halfWidth, options.optionTick, "up"),
        size: rng.int(flow.sizeDist.min, flow.sizeDist.max),
        ttlSteps: rng.int(restingCombos.ttlSteps[0], restingCombos.ttlSteps[1]),
      });
    }
    combos.set(s, list);
  }
  return combos;
}
