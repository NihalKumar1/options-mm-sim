function clean(x) {
  return Math.round(x * 1e10) / 1e10;
}

export function buildStrikes(scenario) {
  const options = scenario?.options;
  if (!options) throw new Error("buildStrikes: scenario.options is missing");
  const { strikeMin, strikeMax, strikeStep } = options;
  for (const [name, value] of [["strikeMin", strikeMin], ["strikeMax", strikeMax], ["strikeStep", strikeStep]]) {
    if (!Number.isFinite(value)) throw new Error(`buildStrikes: ${name} must be a finite number, got ${value}`);
  }
  if (strikeStep <= 0) throw new Error(`buildStrikes: strikeStep must be positive, got ${strikeStep}`);
  if (strikeMin > strikeMax) throw new Error(`buildStrikes: strikeMin ${strikeMin} is above strikeMax ${strikeMax}`);
  const steps = (strikeMax - strikeMin) / strikeStep;
  const count = Math.round(steps);
  if (Math.abs(steps - count) > 1e-9) {
    throw new Error(`buildStrikes: ${strikeMax} - ${strikeMin} is not a whole multiple of ${strikeStep}`);
  }
  const strikes = [];
  for (let i = 0; i <= count; i++) strikes.push(clean(strikeMin + i * strikeStep));
  return strikes;
}

export function atmStrike(strikes, F) {
  if (!Array.isArray(strikes) || strikes.length === 0) throw new Error("atmStrike: strikes must be a non-empty array");
  if (!Number.isFinite(F)) throw new Error(`atmStrike: F must be finite, got ${F}`);
  let best = strikes[0];
  let bestDist = Math.abs(best - F);
  for (const K of strikes) {
    const dist = Math.abs(K - F);
    if (dist < bestDist - 1e-12 || (Math.abs(dist - bestDist) <= 1e-12 && K < best)) {
      best = K;
      bestDist = dist;
    }
  }
  return best;
}
