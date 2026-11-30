import { test } from "node:test";
import assert from "node:assert/strict";
import { createRng, hashString } from "../../public/js/engine/prng.js";

function draws(rng, n) {
  return Array.from({ length: n }, () => rng.uniform());
}

function meanOf(xs) {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

function sdOf(xs) {
  const m = meanOf(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
}

test("same seed string gives the same sequence", () => {
  assert.deepEqual(draws(createRng("abc"), 50), draws(createRng("abc"), 50));
});

test("different seed strings give different sequences", () => {
  assert.notDeepEqual(draws(createRng("abc"), 10), draws(createRng("abd"), 10));
});

test("createRng rejects a missing or empty seed", () => {
  assert.throws(() => createRng(""));
  assert.throws(() => createRng(42));
});

test("uniform stays in [0, 1) with mean near 0.5", () => {
  const xs = draws(createRng("u"), 20000);
  for (const x of xs) assert.ok(x >= 0 && x < 1);
  assert.ok(Math.abs(meanOf(xs) - 0.5) < 0.01);
});

test("int covers both ends inclusively and validates bounds", () => {
  const rng = createRng("int");
  const seen = new Set();
  for (let i = 0; i < 2000; i++) {
    const k = rng.int(3, 7);
    assert.ok(Number.isInteger(k) && k >= 3 && k <= 7);
    seen.add(k);
  }
  assert.deepEqual([...seen].sort(), [3, 4, 5, 6, 7]);
  assert.equal(rng.int(5, 5), 5);
  assert.throws(() => rng.int(2, 1));
  assert.throws(() => rng.int(1.5, 3));
});

test("normal has mean near 0 and sd near 1", () => {
  const rng = createRng("normal");
  const xs = Array.from({ length: 40000 }, () => rng.normal());
  assert.ok(Math.abs(meanOf(xs)) < 0.02);
  assert.ok(Math.abs(sdOf(xs) - 1) < 0.02);
});

test("poisson mean is about lambda", () => {
  for (const lambda of [0.3, 0.8, 2.5]) {
    const rng = createRng(`poisson-${lambda}`);
    const xs = Array.from({ length: 50000 }, () => rng.poisson(lambda));
    assert.ok(Math.abs(meanOf(xs) - lambda) < 0.03, `lambda ${lambda} mean ${meanOf(xs)}`);
  }
  const rng = createRng("p0");
  assert.equal(rng.poisson(0), 0);
  assert.throws(() => rng.poisson(-1));
  assert.throws(() => rng.poisson(Number.NaN));
});

test("weightedChoice follows the weights and validates input", () => {
  const rng = createRng("wc");
  const counts = { a: 0, b: 0, c: 0 };
  for (let i = 0; i < 30000; i++) counts[rng.weightedChoice(["a", "b", "c"], [1, 3, 0])]++;
  assert.equal(counts.c, 0);
  assert.ok(Math.abs(counts.b / 30000 - 0.75) < 0.015);
  assert.throws(() => rng.weightedChoice([], []));
  assert.throws(() => rng.weightedChoice(["a"], [1, 2]));
  assert.throws(() => rng.weightedChoice(["a", "b"], [0, 0]));
  assert.throws(() => rng.weightedChoice(["a"], [-1]));
});

test("fork does not depend on how many draws the parent has taken", () => {
  const fresh = createRng("parent");
  const used = createRng("parent");
  draws(used, 123);
  used.normal();
  assert.deepEqual(draws(fresh.fork("flow"), 20), draws(used.fork("flow"), 20));
});

test("forks with different labels are different streams, and differ from the parent", () => {
  const rng = createRng("parent");
  const a = draws(rng.fork("a"), 10);
  assert.notDeepEqual(a, draws(rng.fork("b"), 10));
  assert.notDeepEqual(a, draws(createRng("parent"), 10));
});

test("hashString is stable hex and sensitive to input", () => {
  assert.match(hashString("x"), /^[0-9a-f]{32}$/);
  assert.equal(hashString("x"), hashString("x"));
  assert.notEqual(hashString("x"), hashString("y"));
});
