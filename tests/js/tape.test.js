import { test } from "node:test";
import assert from "node:assert/strict";
import { generateScenario } from "../../public/js/engine/scenario.js";
import { buildTape, buildFuturesPath, tapeHash } from "../../public/js/engine/tape.js";
import { packageTheo } from "../../public/js/engine/flow.js";
import { tYearsAt, regimeAt } from "../../public/js/engine/market.js";
import { buildStrikes } from "../../public/js/engine/strikes.js";
import { createRng } from "../../public/js/engine/prng.js";
import { loadTemplates, loadFixture, clone, ALL_SEEDS } from "./helpers.js";

const templates = loadTemplates();
const games = ALL_SEEDS.map((seed) => {
  const scenario = generateScenario(seed, templates);
  return { seed, scenario, tape: buildTape(scenario, seed) };
});
const ORDER_KEYS = ["id", "kind", "label", "legs", "limit", "side", "size", "step"];
const QUOTE_KEYS = ["ask", "askSize", "bid", "bidSize", "strike", "type"];
const FIELDS = ["atm", "skew", "curv"];

function onGrid(x, tick) {
  return Math.abs(x / tick - Math.round(x / tick)) < 1e-9;
}

function marketAt(scenario, tape, step) {
  return { F: tape.F[step], tYears: tYearsAt(scenario, step), r: scenario.time.rate, curvePts: tape.trueVol[step] };
}

function allOrders(tape) {
  return [...tape.orders.values()].flat();
}

test("same seed gives an identical tape hash", () => {
  for (const seed of [3, 42, 99]) {
    const a = buildTape(generateScenario(seed, templates), seed);
    const b = buildTape(generateScenario(seed, templates), seed);
    assert.equal(tapeHash(a), tapeHash(b));
  }
});

test("all 100 seeds give different tape hashes", () => {
  assert.equal(new Set(games.map((g) => tapeHash(g.tape))).size, 100);
});

test("the same scenario with a different seed gives a different tape", () => {
  const fixture = loadFixture();
  assert.notEqual(tapeHash(buildTape(fixture, 1)), tapeHash(buildTape(fixture, 2)));
});

test("forked streams are independent: changing flow leaves F, trueVol and competitor quotes alone", () => {
  const { seed, scenario, tape } = games[6];
  const changed = clone(scenario);
  changed.flow.informedShare = 0.1;
  changed.flow.ordersPerStep = [{ fromStep: 0, rate: 2.5 }];
  changed.flow.sizeDist = { min: 1, max: 3 };
  const other = buildTape(changed, seed);
  assert.deepEqual(other.F, tape.F);
  assert.deepEqual(other.trueVol, tape.trueVol);
  assert.deepEqual(other.competitorQuotes, tape.competitorQuotes);
  assert.notDeepEqual(other.orders, tape.orders);
});

test("forked streams are independent: changing the competitor leaves F, trueVol, orders and combos alone", () => {
  const { seed, scenario, tape } = games[11];
  const changed = clone(scenario);
  changed.competitor.aggressiveEpisodes = 3;
  changed.competitor.baseEdge = 0.6;
  const other = buildTape(changed, seed);
  assert.deepEqual(other.F, tape.F);
  assert.deepEqual(other.trueVol, tape.trueVol);
  assert.deepEqual(other.orders, tape.orders);
  assert.deepEqual(other.restingCombos, tape.restingCombos);
  assert.notDeepEqual(other.competitorQuotes, tape.competitorQuotes);
});

test("F and trueVol have numSteps + 1 finite entries", () => {
  for (const { scenario, tape } of games) {
    const n = scenario.time.numSteps + 1;
    assert.equal(tape.F.length, n);
    assert.equal(tape.trueVol.length, n);
    assert.equal(tape.F[0], scenario.underlying.F0);
    for (const F of tape.F) assert.ok(Number.isFinite(F) && F > 0);
    for (const v of tape.trueVol) for (const f of FIELDS) assert.ok(Number.isFinite(v[f]));
  }
});

const OFFSET_KEYS = { atm: "dAtm", skew: "dSkew", curv: "dCurv" };

function heldLevel(scenario, tape) {
  const waypoints = scenario.trueVolWaypoints;
  if (waypoints.length === 0) return { step: 0, curvePts: tape.trueVol[0] };
  const last = waypoints[waypoints.length - 1];
  const curvePts = {};
  for (const f of FIELDS) curvePts[f] = scenario.openVol[f] + last[OFFSET_KEYS[f]];
  return { step: last.step, curvePts };
}

test("true vol ends exactly at the last waypoint's level (the start level with no waypoints), for all 100 seeds", () => {
  for (const { seed, scenario, tape } of games) {
    const end = tape.trueVol[scenario.time.numSteps];
    const { curvePts } = heldLevel(scenario, tape);
    for (const f of FIELDS) assert.ok(Math.abs(end[f] - curvePts[f]) < 1e-12, `seed ${seed} ${f}: end ${end[f]} vs held ${curvePts[f]}`);
  }
  assert.ok(games.some(({ scenario }) => scenario.trueVolWaypoints.length === 0));
});

test("after the last waypoint true vol holds flat, moving only by per-step jitter (within 6 sd), for all 100 seeds", () => {
  for (const { seed, scenario, tape } of games) {
    const { step, curvePts } = heldLevel(scenario, tape);
    for (let s = step + 1; s < scenario.time.numSteps; s++) {
      for (const f of FIELDS) {
        const gap = Math.abs(tape.trueVol[s][f] - curvePts[f]);
        assert.ok(gap <= 6 * scenario.trueVolStepNoise[f] + 1e-12, `seed ${seed} step ${s} ${f}: off the held level by ${gap}`);
      }
    }
  }
});

test("true vol starts within trueVolStartOffset of the opening surface, for all 100 seeds", () => {
  for (const { scenario, tape } of games) {
    for (const f of FIELDS) {
      assert.ok(Math.abs(tape.trueVol[0][f] - scenario.openVol[f]) <= scenario.trueVolStartOffset[f] + 1e-9);
    }
  }
});

test("true vol passes near each waypoint (open + offset, plus small step noise)", () => {
  for (const { scenario, tape } of games) {
    for (const w of scenario.trueVolWaypoints) {
      const atm = tape.trueVol[w.step].atm;
      assert.ok(Math.abs(atm - (scenario.openVol.atm + w.dAtm)) <= 6 * scenario.trueVolStepNoise.atm + 1e-9);
    }
  }
});

test("orders have exactly the SPEC shape and sit on the strike list", () => {
  for (const { scenario, tape } of games) {
    const strikes = new Set(buildStrikes(scenario));
    let lastId = 0;
    for (const [step, list] of tape.orders) {
      assert.ok(step >= 1 && step <= scenario.time.numSteps);
      assert.ok(list.length > 0);
      for (const order of list) {
        assert.deepEqual(Object.keys(order).sort(), ORDER_KEYS);
        assert.equal(order.step, step);
        assert.equal(order.id, lastId + 1);
        lastId = order.id;
        assert.ok(order.side === "buy" || order.side === "sell");
        assert.ok(Number.isInteger(order.size) && order.size >= scenario.flow.sizeDist.min && order.size <= scenario.flow.sizeDist.max);
        assert.ok(Number.isFinite(order.limit));
        assert.equal(typeof order.label, "string");
        for (const leg of order.legs) {
          assert.ok(strikes.has(leg.strike));
          assert.ok(leg.type === "call" || leg.type === "put");
          assert.ok(Number.isInteger(leg.ratio) && leg.ratio !== 0);
        }
        if (order.kind === "option") {
          assert.equal(order.legs.length, 1);
          assert.equal(order.legs[0].ratio, 1);
          assert.match(order.label, /^[CP] \d+(\.\d+)?$/);
        } else {
          assert.equal(order.kind, "spread");
          assert.ok(order.legs.length >= 2);
        }
      }
    }
  }
});

test("order limits sit on the right side of the true theo, within the aggression bounds", () => {
  for (const { scenario, tape } of games) {
    const tick = scenario.options.optionTick;
    for (const order of allOrders(tape)) {
      const theo = packageTheo(order.legs, marketAt(scenario, tape, order.step));
      const edge = order.side === "buy" ? order.limit - theo : theo - order.limit;
      const floored = order.kind === "option" && order.limit === tick;
      if (!floored) assert.ok(edge >= -1e-9 && edge <= scenario.flow.noiseAggression + 1e-9, `edge ${edge}`);
      if (order.kind === "option") assert.ok(order.limit >= tick - 1e-12);
    }
  }
});

test("informed orders use exactly informedAggression", () => {
  const scenario = clone(games[0].scenario);
  scenario.flow.informedShare = 1;
  const tape = buildTape(scenario, 1);
  for (const order of allOrders(tape)) {
    const theo = packageTheo(order.legs, marketAt(scenario, tape, order.step));
    if (order.kind === "option" && order.limit === scenario.options.optionTick) continue;
    const sign = order.side === "buy" ? 1 : -1;
    assert.ok(Math.abs(order.limit - (theo + sign * scenario.flow.informedAggression)) < 1e-9);
  }
});

test("flow includes single options and every configured spread type, and singles lean OTM", () => {
  const labels = games.flatMap((g) => allOrders(g.tape).map((o) => o.label));
  for (const pattern of [/ vert$/, / fly$/, /^RR /, / straddle$/, / strangle$/, /^[CP] /]) {
    assert.ok(labels.some((l) => pattern.test(l)), `no ${pattern}`);
  }
  let otm = 0;
  let singles = 0;
  for (const { tape } of games) {
    for (const order of allOrders(tape)) {
      if (order.kind !== "option") continue;
      const { strike, type } = order.legs[0];
      singles++;
      if ((type === "call") === (strike >= tape.F[order.step])) otm++;
    }
  }
  assert.ok(Math.abs(otm / singles - 0.8) < 0.03, `OTM share ${otm / singles}`);
});

test("competitor quotes exist every step, on the tick grid, with bid <= ask", () => {
  for (const { scenario, tape } of games.slice(0, 20)) {
    const tick = scenario.options.optionTick;
    for (let s = 0; s <= scenario.time.numSteps; s++) {
      const list = tape.competitorQuotes.get(s);
      assert.ok(Array.isArray(list) && list.length > 0, `no quotes at step ${s}`);
      for (const q of list) {
        assert.deepEqual(Object.keys(q).sort(), QUOTE_KEYS);
        assert.ok(onGrid(q.bid, tick) && onGrid(q.ask, tick));
        assert.ok(q.bid >= 0 && q.bid < q.ask);
        assert.equal(q.askSize, scenario.competitor.size);
        assert.equal(q.bidSize, q.bid > 0 ? scenario.competitor.size : 0);
      }
    }
  }
});

test("resting combos carry an id, a spread, prices on the tick grid, a size and a ttl", () => {
  let count = 0;
  for (const { scenario, tape } of games) {
    for (const combo of [...tape.restingCombos.values()].flat()) {
      count++;
      assert.deepEqual(Object.keys(combo).sort(), ["ask", "bid", "id", "size", "spread", "ttlSteps"]);
      assert.ok(combo.spread.legs.length >= 2 && typeof combo.spread.label === "string");
      assert.ok(onGrid(combo.bid, scenario.options.optionTick) && onGrid(combo.ask, scenario.options.optionTick));
      assert.ok(combo.bid <= combo.ask);
      const [lo, hi] = scenario.restingCombos.ttlSteps;
      assert.ok(combo.ttlSteps >= lo && combo.ttlSteps <= hi);
    }
  }
  assert.ok(count > 0);
});

test("unit: realizedVol volDecimal 0.20 gives a realized vol of F near 20% over a long run", () => {
  const scenario = clone(loadFixture());
  scenario.time.numSteps = 40000;
  scenario.realizedVol = [{ fromStep: 0, volDecimal: 0.2 }];
  scenario.jumps = [];
  scenario.driftPerYear = 0;
  const F = buildFuturesPath(scenario, createRng("realized-vol"));
  const returns = F.slice(1).map((x, i) => Math.log(x / F[i]));
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance = returns.reduce((a, x) => a + (x - mean) ** 2, 0) / (returns.length - 1);
  const dtYears = scenario.time.daysPerStep / 252;
  const realized = Math.sqrt(variance / dtYears);
  assert.ok(Math.abs(realized - 0.2) < 0.01, `realized ${realized}`);
});

test("jumps multiply F at their step", () => {
  const scenario = clone(loadFixture());
  const withJump = buildFuturesPath(scenario, createRng("jump"));
  scenario.jumps = [];
  const without = buildFuturesPath(scenario, createRng("jump"));
  assert.ok(Math.abs(withJump[150] / without[150] - (1 - 0.025)) < 1e-12);
  assert.equal(withJump[149], without[149]);
});

test("order arrivals average about ordersPerStep (Poisson mean)", () => {
  let expected = 0;
  let actual = 0;
  for (const { scenario, tape } of games) {
    for (let s = 1; s <= scenario.time.numSteps; s++) expected += regimeAt(scenario.flow.ordersPerStep, s).rate;
    actual += allOrders(tape).length;
  }
  assert.ok(Math.abs(actual / expected - 1) < 0.03, `actual ${actual}, expected ${expected}`);
});

test("buildTape rejects bad seeds and invalid scenarios", () => {
  assert.throws(() => buildTape(loadFixture(), 0), /Seed must be/);
  const broken = clone(loadFixture());
  delete broken.flow;
  assert.throws(() => buildTape(broken, 1), /flow must be an object/);
});
