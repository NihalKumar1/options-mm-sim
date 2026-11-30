import { createRng } from "./prng.js";
import { parseSeed } from "./seed.js";
import { tYearsFromDays } from "./pricing.js";
import { buildStrikes } from "./strikes.js";
import { validateScenario } from "./validate.js";
import { regimeAt } from "./market.js";
import { buildTrueVolPath } from "./truevol.js";
import { buildOrders, buildRestingCombos } from "./flow.js";
import { buildCompetitorQuotes } from "./competitor.js";
import { stableHash } from "./hash.js";

function jumpFactors(jumps) {
  const factors = new Map();
  for (const jump of jumps) factors.set(jump.step, (factors.get(jump.step) ?? 1) * (1 + jump.pct));
  return factors;
}

export function buildFuturesPath(scenario, rng) {
  const { numSteps, daysPerStep } = scenario.time;
  const dtYears = tYearsFromDays(daysPerStep);
  const sqrtDt = Math.sqrt(dtYears);
  const driftPerYear = scenario.driftPerYear;
  const jumps = jumpFactors(scenario.jumps);
  const F = [scenario.underlying.F0];
  for (let s = 0; s < numSteps; s++) {
    const volDecimal = regimeAt(scenario.realizedVol, s).volDecimal;
    const z = rng.normal();
    let next = F[s] * Math.exp((driftPerYear - 0.5 * volDecimal * volDecimal) * dtYears + volDecimal * sqrtDt * z);
    const jump = jumps.get(s + 1);
    if (jump !== undefined) next *= jump;
    F.push(next);
  }
  return F;
}

export function buildTape(scenario, seed) {
  const seedNumber = parseSeed(seed);
  validateScenario(scenario);
  const rng = createRng(`tape:${seedNumber}`);
  const strikes = buildStrikes(scenario);
  const F = buildFuturesPath(scenario, rng.fork("futures"));
  const trueVol = buildTrueVolPath(scenario, rng.fork("trueVol"));
  const orders = buildOrders(scenario, F, trueVol, strikes, rng.fork("flow"));
  const competitorQuotes = buildCompetitorQuotes(scenario, F, trueVol, strikes, rng.fork("competitor"));
  const restingCombos = buildRestingCombos(scenario, F, trueVol, strikes, rng.fork("combos"));
  return { F, trueVol, orders, competitorQuotes, restingCombos };
}

export function tapeHash(tape) {
  return stableHash(tape);
}
