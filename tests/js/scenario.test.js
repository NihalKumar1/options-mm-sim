import { test } from "node:test";
import assert from "node:assert/strict";
import { generateScenario, validateScenario, ENGINE_VERSION } from "../../public/js/engine/scenario.js";
import { buildStrikes, atmStrike } from "../../public/js/engine/strikes.js";
import { loadTemplates, loadFixture, clone, ALL_SEEDS } from "./helpers.js";

const templates = loadTemplates();
const byId = Object.fromEntries(templates.map((t) => [t.id, t]));
const scenarios = ALL_SEEDS.map((seed) => generateScenario(seed, templates));

function onGrid(x, tick) {
  return Math.abs(x / tick - Math.round(x / tick)) < 1e-9;
}

function within(x, range) {
  return x >= range.min - 1e-9 && x <= range.max + 1e-9;
}

test("index.json lists CALM and VOLSPIKE, and each template's id matches", () => {
  assert.deepEqual(templates.map((t) => t.id), ["CALM", "VOLSPIKE"]);
});

test("same seed gives a deep-equal scenario", () => {
  for (const seed of [1, 42, 100]) assert.deepEqual(generateScenario(seed, templates), generateScenario(seed, templates));
});

test("seed strings and numbers give the same scenario", () => {
  assert.deepEqual(generateScenario("42", templates), generateScenario(42, templates));
});

test("all 100 seeds produce valid scenarios stamped with seed, template and version", () => {
  scenarios.forEach((scenario, i) => {
    assert.doesNotThrow(() => validateScenario(scenario));
    assert.equal(scenario.seed, i + 1);
    assert.ok(byId[scenario.templateId]);
    assert.equal(scenario.engineVersion, ENGINE_VERSION);
    assert.equal(scenario.id, undefined);
    assert.equal(scenario.weight, undefined);
  });
});

test("both templates get picked across the 100 seeds", () => {
  const picked = new Set(scenarios.map((s) => s.templateId));
  assert.ok(picked.has("CALM"));
  assert.ok(picked.has("VOLSPIKE"));
});

test("different seeds give different scenarios", () => {
  const keys = new Set(scenarios.map((s) => JSON.stringify(s.underlying) + JSON.stringify(s.openVol)));
  assert.ok(keys.size > 90);
});

test("drawn values stay inside their ranges and land on their ticks", () => {
  for (const s of scenarios) {
    const t = byId[s.templateId];
    assert.ok(within(s.underlying.F0, t.underlying.F0));
    assert.ok(onGrid(s.underlying.F0, t.underlying.F0.tick));
    assert.ok(onGrid(s.time.daysAtStart, 1));
    for (const field of ["atm", "skew", "curv"]) {
      assert.ok(within(s.openVol[field], t.openVol[field]), `${field} ${s.openVol[field]}`);
      assert.ok(onGrid(s.openVol[field], t.openVol[field].tick), `${field} ${s.openVol[field]} off tick`);
    }
    s.trueVolWaypoints.forEach((w, i) => {
      assert.ok(Number.isInteger(w.step));
      assert.ok(within(w.step, t.trueVolWaypoints[i].step));
      assert.ok(within(w.dAtm, t.trueVolWaypoints[i].dAtm));
      assert.equal(w.dCurv, 0);
    });
  }
});

test("step references resolve to the first waypoint's step", () => {
  const spikes = scenarios.filter((s) => s.templateId === "VOLSPIKE");
  assert.ok(spikes.length > 0);
  for (const s of spikes) {
    const step = s.trueVolWaypoints[0].step;
    assert.equal(s.jumps[0].step, step);
    assert.equal(s.realizedVol[1].fromStep, step);
    assert.equal(s.flow.ordersPerStep[1].fromStep, step);
  }
});

test("flow.sizeDist stays a per-order {min, max} range", () => {
  for (const s of scenarios) assert.deepEqual(s.flow.sizeDist, byId[s.templateId].flow.sizeDist);
});

test("strikes are centered on F0 with a nice step", () => {
  for (const s of scenarios) {
    const strikes = buildStrikes(s);
    assert.equal(strikes.length, s.options.numStrikes);
    assert.equal(atmStrike(strikes, s.underlying.F0), strikes[(strikes.length - 1) / 2]);
    assert.ok([1, 2, 2.5, 5, 10, 20, 25, 50, 100].includes(s.options.strikeStep));
    assert.ok(strikes[0] > 0);
  }
});

test("strike step snaps F0 x strikeStepPct to the nearest nice step", () => {
  const template = clone(byId.CALM);
  template.underlying.F0 = 100;
  template.options.strikeStepPct = 0.024;
  template.options.numStrikes = 11;
  const s = generateScenario(1, [template]);
  assert.equal(s.options.strikeStep, 2.5);
  assert.equal(s.options.strikeMin, 87.5);
  assert.equal(s.options.strikeMax, 112.5);
});

test("an F0 exactly between two strikes centers on the lower one, matching atmStrike", () => {
  const template = clone(byId.CALM);
  template.underlying.F0 = 355;
  const s = generateScenario(1, [template]);
  const strikes = buildStrikes(s);
  assert.equal(strikes[(strikes.length - 1) / 2], 350);
  assert.equal(atmStrike(strikes, 355), 350);
});

test("the board-test fixture passes validateScenario", () => {
  assert.doesNotThrow(() => validateScenario(loadFixture()));
});

function mutated(fn) {
  const template = clone(byId.VOLSPIKE);
  fn(template);
  return [template];
}

test("malformed templates throw clear errors", () => {
  assert.throws(() => generateScenario(1, mutated((t) => { t.openVol.atm = { min: 28, max: 16, tick: 0.1 }; })), /VOLSPIKE: openVol\.atm: min 28 is above max 16/);
  assert.throws(() => generateScenario(1, mutated((t) => { t.jumps[0].step = "waypoint5"; })), /VOLSPIKE: jumps\[0\]\.step: "waypoint5" refers to a waypoint/);
  assert.throws(() => generateScenario(1, mutated((t) => { t.jumps[0].step = "midgame"; })), /unknown step reference "midgame"/);
  assert.throws(() => generateScenario(1, mutated((t) => { delete t.id; })), /has no id/);
  assert.throws(() => generateScenario(1, mutated((t) => { t.weight = 0; })), /weight must be a positive number/);
  assert.throws(() => generateScenario(1, mutated((t) => { t.options.numStrikes = 30; })), /numStrikes must be an odd whole number/);
  assert.throws(() => generateScenario(1, mutated((t) => { t.trueVolWaypoints[0].step = { min: 130.5, max: 170 }; })), /step range needs whole-number/);
  assert.throws(() => generateScenario(1, mutated((t) => { t.openVol.atm = { min: 16.05, max: 28, tick: 0.1 }; })), /multiples of tick/);
  assert.throws(() => generateScenario(1, mutated((t) => { t.trueVolWaypoints[1].step = 100; })), /steps must increase/);
  assert.throws(() => generateScenario(1, mutated((t) => { delete t.risk; })), /risk must be an object/);
  assert.throws(() => generateScenario(1, mutated((t) => { t.flow.spreadTypes = ["calendar"]; })), /unknown spread type "calendar"/);
  assert.throws(() => generateScenario(1, mutated((t) => { t.time.daysAtStart = 2; })), /must not expire before the last step/);
  assert.throws(() => generateScenario(1, []), /non-empty array/);
});

test("generateScenario rejects bad seeds", () => {
  for (const bad of [0, 101, "abc", 4.5]) assert.throws(() => generateScenario(bad, templates), /Seed must be/);
});
