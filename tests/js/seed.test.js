import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSeed, SEED_MIN, SEED_MAX } from "../../public/js/engine/seed.js";

test("seed range is 1 to 100", () => {
  assert.equal(SEED_MIN, 1);
  assert.equal(SEED_MAX, 100);
});

test("parseSeed accepts every integer 1 to 100, as numbers and as strings", () => {
  for (let n = 1; n <= 100; n++) {
    assert.equal(parseSeed(n), n);
    assert.equal(parseSeed(String(n)), n);
  }
  assert.equal(parseSeed(" 42 "), 42);
});

test("parseSeed rejects everything else with a clear message", () => {
  for (const bad of ["0", "101", "abc", "4.5", "", " ", "1e2", "-1", "+5", "0x10", 0, 101, 4.5, -3, Number.NaN, null, undefined, {}, [42]]) {
    assert.throws(() => parseSeed(bad), /Seed must be a whole number from 1 to 100/, `accepted ${String(bad)}`);
  }
});
