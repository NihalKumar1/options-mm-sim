import { quoteBoard } from "./state.js";
import { buildStrikes } from "./strikes.js";
import { tYearsAt, trueQuote } from "./market.js";
import { marksFromBoard, pnl } from "./positions.js";

function requireFinite(name, value) {
  if (!Number.isFinite(value)) throw new Error(`${name} must be a finite number, got ${value}`);
}

export function emptyBreaches() {
  return { deltaBreachSteps: 0, vegaBreachSteps: 0 };
}

export function updateBreaches(breachState, greeks, risk) {
  requireFinite("updateBreaches: deltaContracts", greeks?.deltaContracts);
  requireFinite("updateBreaches: vegaDollarsPerVolPt", greeks?.vegaDollarsPerVolPt);
  requireFinite("updateBreaches: deltaLimit", risk?.deltaLimit);
  requireFinite("updateBreaches: vegaLimit", risk?.vegaLimit);
  const deltaBreached = Math.abs(greeks.deltaContracts) > risk.deltaLimit;
  const vegaBreached = Math.abs(greeks.vegaDollarsPerVolPt) > risk.vegaLimit;
  return {
    deltaBreachSteps: breachState.deltaBreachSteps + (deltaBreached ? 1 : 0),
    vegaBreachSteps: breachState.vegaBreachSteps + (vegaBreached ? 1 : 0),
  };
}

export function penaltyDollars(breaches, risk) {
  const penaltyDelta = breaches.deltaBreachSteps * risk.deltaPenaltyPerStep;
  const penaltyVega = breaches.vegaBreachSteps * risk.vegaPenaltyPerStep;
  return { penaltyDelta, penaltyVega, penalty: penaltyDelta + penaltyVega };
}

export function emptyTally() {
  return { fills: 0, volume: 0, futuresVolume: 0, edgeDollars: 0 };
}

export function tallyFills(tally, events) {
  const next = { ...tally };
  for (const event of events) {
    if (event.type !== "fill") continue;
    next.fills += 1;
    next.edgeDollars += event.edgeDollars;
    for (const leg of event.legs) {
      const contracts = event.qty * Math.abs(leg.ratio);
      if (leg.type === "future") next.futuresVolume += contracts;
      else next.volume += contracts;
    }
  }
  return next;
}

export function trueMarks(scenario, tape, strikes) {
  const N = scenario.time.numSteps;
  const F = tape.F[N];
  const tYears = tYearsAt(scenario, N);
  const r = scenario.time.rate;
  const trueCurvePts = tape.trueVol[N];
  const marks = { F, calls: {}, puts: {} };
  for (const K of strikes) {
    marks.calls[K] = trueQuote("call", F, K, tYears, r, trueCurvePts).price;
    marks.puts[K] = trueQuote("put", F, K, tYears, r, trueCurvePts).price;
  }
  return marks;
}

export function finalScore(state, tape, scenario) {
  const N = scenario.time.numSteps;
  if (state.step !== N) throw new Error(`finalScore: the game is not over (step ${state.step} of ${N})`);
  const { options, time, risk } = scenario;
  const strikes = buildStrikes(scenario);
  const F = tape.F[N];
  const rows = quoteBoard(state.player, F, tYearsAt(scenario, N), time.rate, strikes, options.optionTick);
  const pnlOwn = pnl(state.positions, marksFromBoard(rows, F), options.multiplier);
  const pnlTrue = pnl(state.positions, trueMarks(scenario, tape, strikes), options.multiplier);
  const { penaltyDelta, penaltyVega, penalty } = penaltyDollars(state.breaches, risk);
  return {
    pnlOwn,
    pnlTrue,
    deltaBreachSteps: state.breaches.deltaBreachSteps,
    vegaBreachSteps: state.breaches.vegaBreachSteps,
    penaltyDelta,
    penaltyVega,
    penalty,
    score: pnlTrue - penalty,
    fills: state.tally.fills,
    volume: state.tally.volume,
    futuresVolume: state.tally.futuresVolume,
    edgeCaptured: state.tally.edgeDollars,
  };
}
