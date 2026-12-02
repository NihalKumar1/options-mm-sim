import { test } from "node:test";
import assert from "node:assert/strict";
import { generateScenario } from "../../public/js/engine/scenario.js";
import { buildTape } from "../../public/js/engine/tape.js";
import { initState, step, isFinished } from "../../public/js/engine/engine.js";
import { black76 } from "../../public/js/engine/pricing.js";
import { nodeVolDecimalAt } from "../../public/js/engine/nodecurve.js";
import {
  emptyBreaches,
  updateBreaches,
  penaltyDollars,
  emptyTally,
  tallyFills,
  finalScore,
} from "../../public/js/engine/scoring.js";
import { loadTemplates } from "./helpers.js";

const templates = loadTemplates();
const SEED = 42;
const scenario = generateScenario(SEED, templates);
const tape = buildTape(scenario, SEED);
const N = scenario.time.numSteps;
const RISK = { deltaLimit: 50, vegaLimit: 5000, deltaPenaltyPerStep: 100, vegaPenaltyPerStep: 250 };

const greeks = (deltaContracts, vegaDollarsPerVolPt) => ({ deltaContracts, vegaDollarsPerVolPt });

function countBreaches(sequence, risk = RISK) {
  return sequence.reduce((state, g) => updateBreaches(state, g, risk), emptyBreaches());
}

function play(script) {
  let state = initState(scenario, tape);
  const allEvents = [];
  while (!isFinished(state)) {
    const result = step(state, script[state.step + 1] ?? []);
    state = result.state;
    allEvents.push(...result.events);
  }
  return { state, allEvents };
}

test("breaches: exactly at the limit does not count, either sign", () => {
  const result = countBreaches([greeks(50, 5000), greeks(-50, -5000), greeks(0, 0), greeks(49.999, 4999.99)]);
  assert.deepEqual(result, { deltaBreachSteps: 0, vegaBreachSteps: 0 });
});

test("breaches: time in breach only, a huge breach costs the same as a tiny one", () => {
  const tiny = countBreaches([greeks(50.0001, 0), greeks(-50.0001, 0), greeks(0, 5000.01)]);
  const huge = countBreaches([greeks(5000, 0), greeks(-1e6, 0), greeks(0, -1e9)]);
  assert.deepEqual(tiny, { deltaBreachSteps: 2, vegaBreachSteps: 1 });
  assert.deepEqual(huge, tiny);
});

test("breaches: delta and vega count independently, once per step", () => {
  const result = countBreaches([greeks(60, 0), greeks(60, 6000), greeks(0, -6000), greeks(10, 10), greeks(-51, -5001)]);
  assert.deepEqual(result, { deltaBreachSteps: 3, vegaBreachSteps: 3 });
});

test("breaches: updateBreaches is pure and rejects non-finite input", () => {
  const before = emptyBreaches();
  updateBreaches(before, greeks(100, 0), RISK);
  assert.deepEqual(before, emptyBreaches());
  assert.throws(() => updateBreaches(before, greeks(NaN, 0), RISK), /deltaContracts/);
  assert.throws(() => updateBreaches(before, greeks(0, 0), { ...RISK, vegaLimit: undefined }), /vegaLimit/);
});

test("penaltyDollars: per-step penalty times breach steps", () => {
  assert.deepEqual(penaltyDollars({ deltaBreachSteps: 30, vegaBreachSteps: 4 }, RISK), {
    penaltyDelta: 3000,
    penaltyVega: 1000,
    penalty: 4000,
  });
});

test("tallyFills: counts fills, option contracts by |ratio|, futures apart, and sums edge", () => {
  const events = [
    { type: "fill", qty: 10, edgeDollars: 50, legs: [{ type: "call", ratio: 1 }, { type: "call", ratio: -2 }, { type: "call", ratio: 1 }] },
    { type: "fill", qty: 7, edgeDollars: -175, legs: [{ type: "future", ratio: 1 }] },
    { type: "marketTrade", qty: 99 },
    { type: "noTrade" },
    { type: "fill", qty: 3, edgeDollars: 12.5, legs: [{ type: "put", ratio: 1 }] },
  ];
  assert.deepEqual(tallyFills(emptyTally(), events), { fills: 3, volume: 43, futuresVolume: 7, edgeDollars: -112.5 });
});

function handBuiltCase() {
  const strikes = initState(scenario, tape).strikes;
  const kAtm = strikes[Math.floor(strikes.length / 2)];
  const kPut = strikes[Math.floor(strikes.length / 2) - 3];
  const open = scenario.openVol;
  const trueEnd = { atm: open.atm + 2, skew: open.skew - 0.5, curv: open.curv + 0.1 };
  const F = [...tape.F];
  F[N] = kAtm;
  const trueVol = [...tape.trueVol];
  trueVol[N] = trueEnd;
  const handTape = { ...tape, F, trueVol };
  const positions = { calls: { [kAtm]: 5 }, puts: { [kPut]: -3 }, futures: 2, cash: -1234.5 };
  const state = {
    ...initState(scenario, handTape),
    step: N,
    positions,
    breaches: { deltaBreachSteps: 7, vegaBreachSteps: 3 },
    tally: { fills: 4, volume: 20, futuresVolume: 2, edgeDollars: 310 },
  };
  return { state, handTape, kAtm, kPut, trueEnd, positions };
}

const tYearsAtEnd = (scenario.time.daysAtStart - N * scenario.time.daysPerStep) / 252;

function quadraticVol(curvePts) {
  return (K, F) => {
    const m = Math.log(K / F) / 0.1;
    return (curvePts.atm + curvePts.skew * m + curvePts.curv * m * m) / 100;
  };
}

function markBook(positions, F, kAtm, kPut, volAt) {
  const { time, options } = scenario;
  const call = black76("call", F, kAtm, tYearsAtEnd, time.rate, volAt(kAtm, F)).price;
  const put = black76("put", F, kPut, tYearsAtEnd, time.rate, volAt(kPut, F)).price;
  return positions.cash + (5 * call - 3 * put + 2 * F) * options.multiplier;
}

test("finalScore: a small known book marked by hand at F[N], T(N) and trueVol[N]", () => {
  const { state, handTape, kAtm, kPut, trueEnd, positions } = handBuiltCase();
  const result = finalScore(state, handTape, scenario);
  const expectedTrue = markBook(positions, kAtm, kAtm, kPut, quadraticVol(trueEnd));
  const ownVol = (K, F) => nodeVolDecimalAt(state.player.nodeVolPts, K, F, tYearsAtEnd);
  const expectedOwn = markBook(positions, kAtm, kAtm, kPut, ownVol);
  assert.ok(Math.abs(result.pnlTrue - expectedTrue) < 1e-6, `${result.pnlTrue} vs ${expectedTrue}`);
  assert.ok(Math.abs(result.pnlOwn - expectedOwn) < 1e-6, `${result.pnlOwn} vs ${expectedOwn}`);
  const atStart = markBook(positions, kAtm, kAtm, kPut, quadraticVol(handTape.trueVol[0]));
  assert.ok(Math.abs(result.pnlTrue - atStart) > 1, "marked with trueVol[N], not trueVol[0]");
  assert.ok(Math.abs(result.pnlTrue - expectedOwn) > 1, "marked with trueVol[N], not the player's vol");
  const { deltaPenaltyPerStep, vegaPenaltyPerStep } = scenario.risk;
  assert.equal(result.deltaBreachSteps, 7);
  assert.equal(result.vegaBreachSteps, 3);
  assert.equal(result.penaltyDelta, 7 * deltaPenaltyPerStep);
  assert.equal(result.penaltyVega, 3 * vegaPenaltyPerStep);
  assert.equal(result.penalty, 7 * deltaPenaltyPerStep + 3 * vegaPenaltyPerStep);
  assert.equal(result.score, result.pnlTrue - result.penalty);
  assert.deepEqual(
    { fills: result.fills, volume: result.volume, futuresVolume: result.futuresVolume, edgeCaptured: result.edgeCaptured },
    { fills: 4, volume: 20, futuresVolume: 2, edgeCaptured: 310 },
  );
});

test("finalScore throws before the game is over", () => {
  assert.throws(() => finalScore(initState(scenario, tape), tape, scenario), /not over/);
});

const SCRIPT = {
  3: [{ type: "bumpVol", payload: { node: 2, deltaPts: 0.3 } }, { type: "bumpVol", payload: { node: 3, deltaPts: 0.3 } }],
  20: [{ type: "tradeFutures", payload: { side: "buy", qty: 15 } }],
  90: [{ type: "tradeFutures", payload: { side: "sell", qty: 10 } }],
  150: [{ type: "bumpVol", payload: { node: 0, deltaPts: 0.4 } }, { type: "bumpVol", payload: { node: 5, deltaPts: -0.4 } }],
  210: [{ type: "setEdge", payload: { edge: 0.15 } }],
};

test("finalScore: same seed and same action list give an identical score", () => {
  const first = finalScore(play(SCRIPT).state, tape, scenario);
  const second = finalScore(play(SCRIPT).state, tape, scenario);
  assert.deepEqual(first, second);
  assert.ok(first.fills > 0);
});

test("finalScore: the engine tally matches the game's fill events", () => {
  const { state, allEvents } = play(SCRIPT);
  assert.deepEqual(state.tally, tallyFills(emptyTally(), allEvents));
});

test("finalScore: a do-nothing game (quotes pulled, no trades) scores 0", () => {
  const result = finalScore(play({ 1: [{ type: "pullAll" }] }).state, tape, scenario);
  for (const [key, value] of Object.entries(result)) assert.equal(value, 0, key);
});
