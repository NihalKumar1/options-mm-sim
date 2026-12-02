import { test } from "node:test";
import assert from "node:assert/strict";
import { generateScenario } from "../../public/js/engine/scenario.js";
import { buildTape } from "../../public/js/engine/tape.js";
import { initState, step, stateHash, isFinished, applyPlayerActions } from "../../public/js/engine/engine.js";
import { initPlayerState } from "../../public/js/engine/state.js";
import { tYearsFromDays } from "../../public/js/engine/pricing.js";
import { finalScore } from "../../public/js/engine/scoring.js";
import { loadTemplates } from "./helpers.js";

const templates = loadTemplates();
const SEED = 42;
const scenario = generateScenario(SEED, templates);
const tape = buildTape(scenario, SEED);

const bump = (node, deltaPts) => ({ type: "bumpVol", payload: { node, deltaPts } });

const ACTION_SCRIPT = {
  1: [bump(2, 0.1), bump(3, 0.1)],
  5: [{ type: "setEdge", payload: { edge: 0.4 } }],
  40: [bump(0, 0.2), bump(5, -0.2), { type: "setStrikeOverride", payload: { strike: scenario.options.strikeMin, size: 0 } }],
  120: [{ type: "pullAll" }],
  121: [{ type: "requote" }, bump(1, 0.05)],
  250: [{ type: "setQuoteSize", payload: { size: 7 } }],
  30: [{ type: "tradeFutures", payload: { side: "buy", qty: 4 } }],
  60: [hitFirstCompetitor(59), { type: "tradeFutures", payload: { side: "sell", qty: 10 } }],
  200: [{ type: "tradeFutures", payload: { side: "buy", qty: 10 } }, { type: "tradeFutures", payload: { side: "sell", qty: 2 } }],
};

function hitFirstCompetitor(atStep) {
  const quote = tape.competitorQuotes.get(atStep)[0];
  return { type: "hitCompetitor", payload: { strike: quote.strike, type: quote.type, side: "buy", size: quote.askSize } };
}

function play(script) {
  let state = initState(scenario, tape);
  const hashes = [stateHash(state)];
  while (!isFinished(state)) {
    state = step(state, script[state.step + 1] ?? []).state;
    hashes.push(stateHash(state));
  }
  return { state, hashes };
}

test("initState opens at step 0 with F0, the full DTE and the opening player state", () => {
  const state = initState(scenario, tape);
  assert.equal(state.step, 0);
  assert.equal(state.F, scenario.underlying.F0);
  assert.equal(state.daysToExpiry, scenario.time.daysAtStart);
  assert.equal(state.tYears, scenario.time.daysAtStart / 252);
  assert.deepEqual(state.player, initPlayerState(scenario, scenario.time.daysAtStart / 252));
  assert.equal(state.strikes.length, scenario.options.numStrikes);
});

test("initState rejects a tape of the wrong length", () => {
  assert.throws(() => initState(scenario, { ...tape, F: tape.F.slice(1) }), /numSteps \+ 1/);
});

test("step advances the clock: step, F from the tape, DTE decays", () => {
  const { state } = step(initState(scenario, tape));
  assert.equal(state.step, 1);
  assert.equal(state.F, tape.F[1]);
  assert.ok(Math.abs(state.daysToExpiry - (scenario.time.daysAtStart - scenario.time.daysPerStep)) < 1e-12);
});

test("unit: tYears is trading days to expiry / 252", () => {
  let state = initState(scenario, tape);
  for (let i = 0; i < 10; i++) state = step(state).state;
  assert.equal(state.tYears, tYearsFromDays(state.daysToExpiry));
  assert.ok(Math.abs(state.tYears - (scenario.time.daysAtStart - 10 * scenario.time.daysPerStep) / 252) < 1e-12);
});

test("step does not mutate the previous state", () => {
  const start = initState(scenario, tape);
  const before = stateHash(start);
  step(start, [bump(2, 1)]);
  assert.equal(start.step, 0);
  assert.equal(stateHash(start), before);
});

test("queued actions apply at the step boundary, in order", () => {
  const start = initState(scenario, tape);
  const { state } = step(start, [bump(3, 0.1), bump(3, 0.25), { type: "setEdge", payload: { edge: 0.5 } }]);
  assert.ok(Math.abs(state.player.nodeVolPts[3] - (start.player.nodeVolPts[3] + 0.35)) < 1e-12);
  assert.equal(state.player.edge, 0.5);
  const strike = scenario.options.strikeMin;
  const setThenClear = step(start, [
    { type: "setStrikeOverride", payload: { strike, size: 0 } },
    { type: "clearStrikeOverride", payload: { strike } },
  ]).state;
  const clearThenSet = step(start, [
    { type: "clearStrikeOverride", payload: { strike } },
    { type: "setStrikeOverride", payload: { strike, size: 0 } },
  ]).state;
  assert.equal(setThenClear.player.sizeOverrides[strike], undefined);
  assert.equal(clearThenSet.player.sizeOverrides[strike], 0);
});

test("applyPlayerActions previews exactly what the next step applies", () => {
  const start = initState(scenario, tape);
  const actions = [bump(1, 0.3), { type: "pullAll" }];
  const preview = applyPlayerActions(start.player, actions, scenario.options.optionTick);
  assert.deepEqual(step(start, actions).state.player, preview);
});

test("every tape order ends as market trades or a noTrade, never both", () => {
  let state = initState(scenario, tape);
  let seen = 0;
  while (!isFinished(state)) {
    const result = step(state);
    state = result.state;
    const orders = tape.orders.get(state.step) ?? [];
    const traded = new Set(result.events.filter((e) => e.type === "marketTrade").map((e) => e.orderId));
    const unfilled = new Set(result.events.filter((e) => e.type === "noTrade").map((e) => e.order.id));
    for (const order of orders) assert.ok(traded.has(order.id) !== unfilled.has(order.id), `order ${order.id}`);
    assert.equal(traded.size + unfilled.size, orders.length);
    for (const event of result.events) assert.equal(event.step, state.step);
    seen += orders.length;
  }
  assert.equal(seen, [...tape.orders.values()].flat().length);
});

test("the game finishes at numSteps and stepping past it throws", () => {
  const { state } = play({});
  assert.equal(state.step, scenario.time.numSteps);
  assert.ok(isFinished(state));
  assert.throws(() => step(state), /game is over/);
});

test("sitting over the delta limit for 30 steps counts exactly 30 breach steps", () => {
  const { deltaLimit, deltaPenaltyPerStep } = scenario.risk;
  const qty = deltaLimit + 10;
  const script = {
    1: [{ type: "pullAll" }],
    10: [{ type: "tradeFutures", payload: { side: "buy", qty } }],
    40: [{ type: "tradeFutures", payload: { side: "sell", qty } }],
  };
  let state = initState(scenario, tape);
  while (!isFinished(state)) {
    assert.equal(state.gameOver, false);
    state = step(state, script[state.step + 1] ?? []).state;
    if (state.step === 39) assert.equal(state.breaches.deltaBreachSteps, 30);
  }
  assert.equal(state.gameOver, true);
  assert.deepEqual(state.breaches, { deltaBreachSteps: 30, vegaBreachSteps: 0 });
  assert.equal(finalScore(state, tape, scenario).penaltyDelta, 30 * deltaPenaltyPerStep);
});

test("a malformed action throws", () => {
  assert.throws(() => step(initState(scenario, tape), [{ type: "launchRocket" }]), /unknown action type/);
  assert.throws(() => step(initState(scenario, tape), "bumpVol"), /actions must be an array/);
});

test("replay: the same action list gives an identical stateHash at every step", () => {
  const first = play(ACTION_SCRIPT);
  const second = play(ACTION_SCRIPT);
  assert.equal(first.hashes.length, scenario.time.numSteps + 1);
  assert.deepEqual(first.hashes, second.hashes);
});

test("replay: a different action list changes the hash from that step on", () => {
  const base = play(ACTION_SCRIPT).hashes;
  const other = play({ ...ACTION_SCRIPT, 5: [{ type: "setEdge", payload: { edge: 0.3 } }] }).hashes;
  assert.deepEqual(other.slice(0, 5), base.slice(0, 5));
  assert.notEqual(other[5], base[5]);
});
