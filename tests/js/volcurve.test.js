import { test } from "node:test";
import assert from "node:assert/strict";
import { black76, tYearsFromDays } from "../../public/js/engine/pricing.js";
import { volDecimalAt } from "../../public/js/engine/volcurve.js";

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
  const up = { ...curvePts, skew: curvePts.skew + 0.1 };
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
