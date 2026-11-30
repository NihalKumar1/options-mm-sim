import { roundToTick } from "./pricing.js";
import { regimeAt, tYearsAt, trueQuote } from "./market.js";

const MAX_SPREAD_WIDTH_STRIKES = 2;

function letter(type) {
  return type === "call" ? "C" : "P";
}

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
    const legs = [{ strike: strikes[i], type, ratio: 1 }, { strike: strikes[j], type, ratio: -1 }];
    const [lo, hi] = [strikes[Math.min(i, j)], strikes[Math.max(i, j)]];
    return { legs, label: `${letter(type)} ${lo}/${hi} vert` };
  },
  butterfly(i, w, strikes, F) {
    if (i - w < 0 || i + w >= strikes.length) return null;
    const type = otmType(strikes[i], F);
    const legs = [
      { strike: strikes[i - w], type, ratio: 1 },
      { strike: strikes[i], type, ratio: -2 },
      { strike: strikes[i + w], type, ratio: 1 },
    ];
    return { legs, label: `${letter(type)} ${strikes[i - w]}/${strikes[i]}/${strikes[i + w]} fly` };
  },
  riskReversal(i, w, strikes) {
    if (i - w < 0 || i + w >= strikes.length) return null;
    const legs = [{ strike: strikes[i + w], type: "call", ratio: 1 }, { strike: strikes[i - w], type: "put", ratio: -1 }];
    return { legs, label: `RR ${strikes[i - w]}P/${strikes[i + w]}C` };
  },
  straddle(i, w, strikes) {
    const legs = [{ strike: strikes[i], type: "call", ratio: 1 }, { strike: strikes[i], type: "put", ratio: 1 }];
    return { legs, label: `${strikes[i]} straddle` };
  },
  strangle(i, w, strikes) {
    if (i - w < 0 || i + w >= strikes.length) return null;
    const legs = [{ strike: strikes[i - w], type: "put", ratio: 1 }, { strike: strikes[i + w], type: "call", ratio: 1 }];
    return { legs, label: `${strikes[i - w]}/${strikes[i + w]} strangle` };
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
  return { legs: [{ strike: K, type, ratio: 1 }], label: `${letter(type)} ${K}` };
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
