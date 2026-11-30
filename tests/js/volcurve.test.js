import { test } from "node:test";
import assert from "node:assert/strict";
import { black76, tYearsFromDays } from "../../public/js/engine/pricing.js";
import { volDecimalAt, bump, slopePerSkewPt } from "../../public/js/engine/volcurve.js";

function close(actual, expected, tol, label = "") {
  assert.ok(Math.abs(actual - expected) <= tol, `${label} expected ${expected}, got ${actual} (tol ${tol})`);
}

const curvePts = { atm: 21.0, skew: -3.0, curv: 0.8 };
const m = (K, F) => Math.log(K / F) / 0.1;

test("unit: volDecimalAt returns decimals (0.21), not points (21)", () => {
  assert.equal(volDecimalAt(curvePts, 370, 370), 0.21);
  assert.ok(volDecimalAt(curvePts, 300, 370) < 1);
});

test("volDecimalAt at K = F equals atm / 100", () => {
  close(volDecimalAt(curvePts, 370, 370), 0.21, 1e-15);
  close(volDecimalAt({ atm: 35.5, skew: 4, curv: 2 }, 412.25, 412.25), 0.355, 1e-15);
});

test("volDecimalAt follows the quadratic in moneyness units of 10% log-moneyness", () => {
  const K = 370 * Math.exp(-0.15);
  close(m(K, 370), -1.5, 1e-12);
  close(volDecimalAt(curvePts, K, 370), (21 + -3 * -1.5 + 0.8 * 2.25) / 100, 1e-12);
  close(volDecimalAt({ atm: 20, skew: 2, curv: 0 }, 370 * Math.exp(0.1), 370), 0.22, 1e-12);
});

test("negative skew makes low strikes carry higher vol", () => {
  const flat = { atm: 21, skew: -3, curv: 0 };
  assert.ok(volDecimalAt(flat, 300, 370) > 0.21);
  assert.ok(volDecimalAt(flat, 450, 370) < 0.21);
  const positive = { atm: 21, skew: 3, curv: 0 };
  assert.ok(volDecimalAt(positive, 300, 370) < 0.21);
  assert.ok(volDecimalAt(positive, 450, 370) > 0.21);
});

test("raising skew cheapens OTM puts and richens OTM calls", () => {
  const tYears = tYearsFromDays(60);
  const up = bump(curvePts, "skew", 0.1);
  const put = (p) => black76("put", 370, 320, tYears, 0.05, volDecimalAt(p, 320, 370)).price;
  const call = (p) => black76("call", 370, 420, tYears, 0.05, volDecimalAt(p, 420, 370)).price;
  assert.ok(put(up) < put(curvePts));
  assert.ok(call(up) > call(curvePts));
});

test("volDecimalAt applies the floor in vol points", () => {
  const steep = { atm: 5, skew: -10, curv: 0 };
  close(volDecimalAt(steep, 600, 370), 0.01, 1e-15);
  close(volDecimalAt(steep, 600, 370, 2.5), 0.025, 1e-15);
  close(volDecimalAt({ atm: -4, skew: 0, curv: 0 }, 370, 370), 0.01, 1e-15);
  close(volDecimalAt(curvePts, 370, 370, 30), 0.3, 1e-15);
});

test("bump returns a new object and leaves the original alone", () => {
  const original = { atm: 21, skew: -3, curv: 0.8 };
  const bumped = bump(original, "atm", 0.1);
  assert.notEqual(bumped, original);
  assert.deepEqual(original, { atm: 21, skew: -3, curv: 0.8 });
  close(bumped.atm, 21.1, 1e-12);
  assert.equal(bumped.skew, -3);
  assert.equal(bumped.curv, 0.8);
  close(bump(original, "skew", 0.1).skew, -2.9, 1e-12);
  close(bump(original, "curv", -0.05).curv, 0.75, 1e-12);
});

test("bump rejects unknown fields and non-finite deltas", () => {
  assert.throws(() => bump(curvePts, "vol", 1), /field/);
  assert.throws(() => bump(curvePts, "atm", Number.NaN), /deltaPts/);
});

test("unit: slopePerSkewPt is about the price change for a +1.0 skew-point bump", () => {
  const tYears = tYearsFromDays(60);
  for (const [type, K] of [["put", 300], ["put", 340], ["call", 400], ["call", 440]]) {
    const price = (p) => black76(type, 370, K, tYears, 0.05, volDecimalAt(p, K, 370)).price;
    const central = (price(bump(curvePts, "skew", 1)) - price(bump(curvePts, "skew", -1))) / 2;
    const s = slopePerSkewPt(type, 370, K, tYears, 0.05, curvePts);
    assert.ok(Math.abs(s - central) <= 0.01 * Math.abs(central), `${type} K=${K}: ${s} vs ${central}`);
    const oneSided = price(bump(curvePts, "skew", 1)) - price(curvePts);
    const ratio = s / oneSided;
    assert.ok(ratio > 0.75 && ratio < 1.25, `${type} K=${K}: ${s} vs ${oneSided}`);
  }
});

test("slopePerSkewPt equals vegaPerVolPt times moneyness when the floor is not active", () => {
  const tYears = tYearsFromDays(60);
  for (const type of ["call", "put"]) {
    for (const K of [280, 320, 360, 370, 380, 420, 480]) {
      const vega = black76(type, 370, K, tYears, 0.05, volDecimalAt(curvePts, K, 370)).vegaPerVolPt;
      close(slopePerSkewPt(type, 370, K, tYears, 0.05, curvePts), vega * m(K, 370), 1e-6, `${type} K=${K}`);
    }
  }
});

test("slopePerSkewPt is negative below F, positive above, and zero at F", () => {
  const tYears = tYearsFromDays(60);
  assert.ok(slopePerSkewPt("put", 370, 320, tYears, 0.05, curvePts) < 0);
  assert.ok(slopePerSkewPt("call", 370, 420, tYears, 0.05, curvePts) > 0);
  close(slopePerSkewPt("call", 370, 370, tYears, 0.05, curvePts), 0, 1e-12);
});

test("slopePerSkewPt is the same for a call and a put at the same strike", () => {
  const tYears = tYearsFromDays(30);
  for (const K of [300, 350, 400, 450]) {
    close(slopePerSkewPt("call", 370, K, tYears, 0.05, curvePts), slopePerSkewPt("put", 370, K, tYears, 0.05, curvePts), 1e-8, `K=${K}`);
  }
});

test("slopePerSkewPt does not mutate curvePts", () => {
  const p = { atm: 21, skew: -3, curv: 0.8 };
  slopePerSkewPt("call", 370, 400, 0.2, 0.05, p);
  assert.deepEqual(p, { atm: 21, skew: -3, curv: 0.8 });
});
