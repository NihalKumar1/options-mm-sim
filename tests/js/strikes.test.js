import { test } from "node:test";
import assert from "node:assert/strict";
import { buildStrikes, atmStrike } from "../../public/js/engine/strikes.js";

const scenario = (strikeMin, strikeMax, strikeStep) => ({ options: { strikeMin, strikeMax, strikeStep } });

test("buildStrikes builds 260 to 560 by 10", () => {
  const strikes = buildStrikes(scenario(260, 560, 10));
  assert.equal(strikes.length, 31);
  assert.equal(strikes[0], 260);
  assert.equal(strikes[30], 560);
  for (let i = 1; i < strikes.length; i++) assert.equal(strikes[i] - strikes[i - 1], 10);
});

test("buildStrikes has no float drift with fractional steps", () => {
  assert.deepEqual(buildStrikes(scenario(97.5, 102.5, 2.5)), [97.5, 100, 102.5]);
  const tenths = buildStrikes(scenario(0.1, 1.0, 0.1));
  assert.deepEqual(tenths, [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0]);
});

test("buildStrikes handles a single strike", () => {
  assert.deepEqual(buildStrikes(scenario(370, 370, 10)), [370]);
});

test("buildStrikes rejects malformed grids", () => {
  assert.throws(() => buildStrikes(scenario(260, 565, 10)), /multiple/);
  assert.throws(() => buildStrikes(scenario(560, 260, 10)), /above/);
  assert.throws(() => buildStrikes(scenario(260, 560, 0)), /positive/);
  assert.throws(() => buildStrikes(scenario(260, 560, -10)), /positive/);
  assert.throws(() => buildStrikes(scenario(260, undefined, 10)), /strikeMax/);
  assert.throws(() => buildStrikes({}), /options/);
});

test("atmStrike picks the nearest strike", () => {
  const strikes = buildStrikes(scenario(260, 560, 10));
  assert.equal(atmStrike(strikes, 369.25), 370);
  assert.equal(atmStrike(strikes, 364.9), 360);
  assert.equal(atmStrike(strikes, 370), 370);
  assert.equal(atmStrike(strikes, 100), 260);
  assert.equal(atmStrike(strikes, 900), 560);
});

test("atmStrike breaks exact ties toward the lower strike", () => {
  const strikes = buildStrikes(scenario(260, 560, 10));
  assert.equal(atmStrike(strikes, 365), 360);
  assert.equal(atmStrike([370, 360], 365), 360);
  assert.equal(atmStrike([97.5, 100, 102.5], 101.25), 100);
});

test("atmStrike rejects bad input", () => {
  assert.throws(() => atmStrike([], 370), /non-empty/);
  assert.throws(() => atmStrike([360, 370], Number.NaN), /finite/);
});
