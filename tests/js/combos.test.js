import { test } from "node:test";
import assert from "node:assert/strict";
import { generateScenario } from "../../public/js/engine/scenario.js";
import { buildTape } from "../../public/js/engine/tape.js";
import { initState, step, stateHash, isFinished, boardRows } from "../../public/js/engine/engine.js";
import { applyTradeAction, liveCombos, recentSpreadOrders } from "../../public/js/engine/trading.js";
import { spreadTheo } from "../../public/js/engine/spreads.js";
import { loadTemplates } from "./helpers.js";

const templates = loadTemplates();
const SEED = 42;
const scenario = generateScenario(SEED, templates);
const tape = buildTape(scenario, SEED);
const { multiplier } = scenario.options;
const numSteps = scenario.time.numSteps;
const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`);

const PULL = { type: "pullAll" };
const tradeCombo = (comboId, side, qty) => ({ type: "tradeCombo", payload: { comboId, side, qty } });

function postedCombos() {
  return [...tape.restingCombos.entries()].flatMap(([postedStep, list]) => list.map((combo) => ({ ...combo, postedStep })));
}

const target = postedCombos().find((c) => c.postedStep >= 2 && c.postedStep + c.ttlSteps < numSteps && c.size >= 4);
const lastLive = target.postedStep + target.ttlSteps - 1;

const stateCache = new Map();
function pulledStateAt(stepNumber) {
  if (stateCache.has(stepNumber)) return stateCache.get(stepNumber);
  let state = initState(scenario, tape);
  while (state.step < stepNumber) state = step(state, state.step === 0 ? [PULL] : []).state;
  stateCache.set(stepNumber, state);
  return state;
}

function eventsOf(result, type) {
  return result.events.filter((e) => e.type === type);
}

function liveIds(state) {
  return liveCombos(state).map((c) => c.id);
}

test("liveCombos: a combo posted at p with ttl N is live at p … p+N−1", () => {
  const start = initState(scenario, tape);
  const at = (s) => liveCombos({ ...start, step: s }).find((c) => c.id === target.id);
  assert.equal(at(target.postedStep - 1), undefined);
  assert.equal(at(target.postedStep).stepsLeft, target.ttlSteps);
  assert.equal(at(lastLive).stepsLeft, 1);
  assert.equal(at(lastLive + 1), undefined);
  assert.deepEqual(at(target.postedStep), {
    id: target.id, spread: target.spread, bid: target.bid, ask: target.ask, size: target.size, postedStep: target.postedStep, stepsLeft: target.ttlSteps,
  });
});

test("liveCombos matches a brute-force scan of the tape at every step", () => {
  const start = initState(scenario, tape);
  const all = postedCombos();
  for (let s = 0; s <= numSteps; s++) {
    const expected = all.filter((c) => c.postedStep <= s && s <= c.postedStep + c.ttlSteps - 1).map((c) => c.id).sort((a, b) => a - b);
    assert.deepEqual(liveIds({ ...start, step: s }).sort((a, b) => a - b), expected, `step ${s}`);
  }
});

test("tradeCombo buy fills at the ask: positions per leg, cash, theo and edge", () => {
  const state = pulledStateAt(target.postedStep);
  const result = step(state, [tradeCombo(target.id, "buy", 3)]);
  const [fill] = eventsOf(result, "fill");
  assert.equal(fill.source, "tradeCombo");
  assert.equal(fill.comboId, target.id);
  assert.equal(fill.label, target.spread.label);
  assert.equal(fill.playerSide, "buy");
  assert.equal(fill.qty, 3);
  assert.equal(fill.price, target.ask);
  close(fill.legs.reduce((sum, leg) => sum + leg.ratio * leg.price, 0), target.ask);
  const theo = spreadTheo(target.spread, boardRows(state));
  close(fill.theo, theo);
  close(fill.edgeDollars, 3 * (theo - target.ask) * multiplier, 1e-6);
  for (const leg of target.spread.legs) {
    const book = leg.type === "call" ? "calls" : "puts";
    const before = state.positions[book][leg.strike] ?? 0;
    assert.equal((result.state.positions[book][leg.strike] ?? 0) - before, 3 * leg.ratio);
  }
  close(result.state.positions.cash - state.positions.cash, -3 * target.ask * multiplier, 1e-6);
  const [print] = eventsOf(result, "marketTrade").filter((e) => e.aggressor === "player");
  assert.deepEqual([print.counterparty, print.aggressorSide, print.qty, print.price], ["resting", "buy", 3, target.ask]);
  assert.equal(result.state.comboUsed[target.id], 3);
});

test("tradeCombo sell fills at the bid and books the opposite position", () => {
  const state = pulledStateAt(target.postedStep);
  const { ctx, events } = applyTradeAction(state, tradeCombo(target.id, "sell", 2), state.step + 1);
  assert.equal(events[0].price, target.bid);
  assert.equal(events[0].playerSide, "sell");
  for (const leg of target.spread.legs) {
    const book = leg.type === "call" ? "calls" : "puts";
    assert.equal((ctx.positions[book][leg.strike] ?? 0) - (state.positions[book][leg.strike] ?? 0), -2 * leg.ratio);
  }
  close(ctx.positions.cash - state.positions.cash, 2 * target.bid * multiplier, 1e-6);
});

test("tradeCombo: a partial fill leaves the rest live, over-asking caps, and a used-up combo is rejected", () => {
  let state = pulledStateAt(target.postedStep);
  state = step(state, [tradeCombo(target.id, "buy", 3)]).state;
  const remaining = liveCombos(state).find((c) => c.id === target.id);
  assert.equal(remaining.size, target.size - 3);
  const second = step(state, [tradeCombo(target.id, "sell", 999)]);
  assert.equal(eventsOf(second, "fill")[0].qty, target.size - 3);
  assert.equal(second.state.comboUsed[target.id], target.size);
  assert.ok(!liveIds(second.state).includes(target.id));
  const third = step(second.state, [tradeCombo(target.id, "buy", 1)]);
  assert.equal(eventsOf(third, "fill").length, 0);
  assert.equal(eventsOf(third, "actionRejected")[0].reason, "That combo quote is no longer live");
});

test("tradeCombo: a second action in the same queue sees the depleted size", () => {
  const state = pulledStateAt(target.postedStep);
  const result = step(state, [tradeCombo(target.id, "buy", target.size - 1), tradeCombo(target.id, "buy", 5)]);
  assert.deepEqual(eventsOf(result, "fill").map((f) => f.qty), [target.size - 1, 1]);
});

test("tradeCombo fills on the last live step and is rejected after the TTL or before posting", () => {
  const last = step(pulledStateAt(lastLive), [tradeCombo(target.id, "buy", 1)]);
  assert.equal(eventsOf(last, "fill")[0].qty, 1);
  for (const s of [lastLive + 1, target.postedStep - 1]) {
    const result = step(pulledStateAt(s), [tradeCombo(target.id, "buy", 1)]);
    assert.equal(eventsOf(result, "fill").length, 0, `step ${s}`);
    assert.equal(eventsOf(result, "actionRejected").length, 1, `step ${s}`);
    assert.deepEqual(result.state.comboUsed, {});
  }
});

test("malformed tradeCombo actions throw", () => {
  const start = initState(scenario, tape);
  assert.throws(() => step(start, [tradeCombo(1.5, "buy", 1)]), /comboId/);
  assert.throws(() => step(start, [tradeCombo(1, "hold", 1)]), /side/);
  assert.throws(() => step(start, [tradeCombo(1, "buy", 0)]), /qty/);
});

test("replay with tradeCombo: identical hashes, and they differ from a run without it", () => {
  const script = {
    1: [PULL],
    [target.postedStep + 1]: [tradeCombo(target.id, "buy", 2)],
    [target.postedStep + 3]: [tradeCombo(target.id, "sell", 1)],
    [lastLive + 2]: [tradeCombo(target.id, "buy", 1)],
  };
  const play = (actions) => {
    let state = initState(scenario, tape);
    const hashes = [stateHash(state)];
    while (!isFinished(state)) {
      state = step(state, actions[state.step + 1] ?? []).state;
      hashes.push(stateHash(state));
    }
    return { state, hashes };
  };
  const a = play(script);
  const b = play(script);
  assert.deepEqual(a.hashes, b.hashes);
  assert.equal(a.state.comboUsed[target.id], 3);
  const without = play({ 1: [PULL] });
  assert.deepEqual(without.hashes.slice(0, target.postedStep + 1), a.hashes.slice(0, target.postedStep + 1));
  assert.notEqual(without.hashes[target.postedStep + 1], a.hashes[target.postedStep + 1]);
});

test("recentSpreadOrders returns the spread orders of the last N steps", () => {
  const recent = recentSpreadOrders(tape, 120, 10);
  const expected = [];
  for (let s = 111; s <= 120; s++) expected.push(...(tape.orders.get(s) ?? []).filter((o) => o.kind === "spread"));
  assert.deepEqual(recent, expected);
  assert.ok(recent.every((o) => o.step > 110 && o.step <= 120));
  assert.deepEqual(recentSpreadOrders(tape, 0, 10), []);
});
