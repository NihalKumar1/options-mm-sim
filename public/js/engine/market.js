import { black76, tYearsFromDays } from "./pricing.js";
import { volDecimalAt } from "./volcurve.js";

export function regimeAt(regimes, step) {
  let current = regimes[0];
  for (const regime of regimes) {
    if (regime.fromStep <= step) current = regime;
  }
  return current;
}

export function daysToExpiryAt(scenario, step) {
  return scenario.time.daysAtStart - step * scenario.time.daysPerStep;
}

export function tYearsAt(scenario, step) {
  return tYearsFromDays(daysToExpiryAt(scenario, step));
}

export function trueQuote(type, F, K, tYears, r, trueCurvePts) {
  return black76(type, F, K, tYears, r, volDecimalAt(trueCurvePts, K, F));
}
