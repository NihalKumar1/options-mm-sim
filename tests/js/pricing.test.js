import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DAYS_PER_YEAR,
  tYearsFromDays,
  normCdf,
  normPdf,
  black76,
  roundToTick,
  toEighths,
  fromEighths,
} from "../../public/js/engine/pricing.js";

function close(actual, expected, tol, label = "") {
  assert.ok(Math.abs(actual - expected) <= tol, `${label} expected ${expected}, got ${actual} (tol ${tol})`);
}

test("DAYS_PER_YEAR is 252", () => {
  assert.equal(DAYS_PER_YEAR, 252);
});

test("unit: tYears = days / 252, so 252 days prices the same as tYears = 1", () => {
  assert.equal(tYearsFromDays(252), 1);
  assert.equal(tYearsFromDays(63), 0.25);
  assert.equal(tYearsFromDays(0), 0);
  assert.deepEqual(black76("call", 370, 380, tYearsFromDays(252), 0.05, 0.21), black76("call", 370, 380, 1, 0.05, 0.21));
  assert.notEqual(black76("call", 370, 380, tYearsFromDays(365), 0.05, 0.21).price, black76("call", 370, 380, 1, 0.05, 0.21).price);
  assert.throws(() => tYearsFromDays(Number.NaN), /finite/);
});

test("unit: vegaPerVolPt is the price change for +1 vol point (0.01), not +1.00", () => {
  const tYears = tYearsFromDays(60);
  for (const [type, K, volDecimal] of [["call", 370, 0.21], ["put", 330, 0.25], ["call", 420, 0.4]]) {
    const g = black76(type, 370, K, tYears, 0.05, volDecimal);
    const bumped = black76(type, 370, K, tYears, 0.05, volDecimal + 0.01).price;
    const diff = bumped - g.price;
    assert.ok(Math.abs(g.vegaPerVolPt - diff) <= 0.02 * Math.abs(diff), `${type} K=${K}: ${g.vegaPerVolPt} vs ${diff}`);
    assert.ok(Math.abs(g.vegaPerVolPt * 100 - diff) > 10 * Math.abs(diff), `${type} K=${K} is not per 1.00`);
  }
});

test("unit: thetaPerDay is price(tYears - 1/252) - price(tYears)", () => {
  const tYears = tYearsFromDays(30);
  for (const type of ["call", "put"]) {
    const g = black76(type, 370, 375, tYears, 0.05, 0.21);
    const tomorrow = black76(type, 370, 375, tYearsFromDays(29), 0.05, 0.21).price;
    close(g.thetaPerDay, tomorrow - g.price, 1e-12, `${type} thetaPerDay`);
  }
});

test("normCdf and normPdf match Python statistics.NormalDist", () => {
  const ref = [
    [0, 0.5, 0.3989422804014327],
    [1, 0.8413447460685428, 0.24197072451914337],
    [-1, 0.15865525393145707, 0.24197072451914337],
    [1.96, 0.9750021048517796, 0.058440944333451476],
    [-1.96, 0.024997895148220435, 0.058440944333451476],
    [3, 0.9986501019683699, 0.0044318484119380075],
    [-3, 0.0013498980316300959, 0.0044318484119380075],
    [8, 0.9999999999999993, 5.052271083536893e-15],
    [-8, 6.220960574271819e-16, 5.052271083536893e-15],
    [0.3, 0.6179114221889526, 0.38138781546052414],
    [-0.7, 0.24196365222307303, 0.31225393336676127],
    [5.5, 0.9999999810104375, 1.0769760042543276e-7],
  ];
  for (const [x, cdf, pdf] of ref) {
    close(normCdf(x), cdf, 1e-12, `cdf(${x})`);
    close(normPdf(x), pdf, 1e-12, `pdf(${x})`);
  }
});

test("normCdf relative accuracy in the far left tail", () => {
  close(normCdf(-8) / 6.220960574271819e-16, 1, 1e-12, "cdf(-8) ratio");
});

test("normCdf is symmetric and monotone", () => {
  let prev = 0;
  for (let x = -10; x <= 10; x += 0.01) {
    const c = normCdf(x);
    close(c + normCdf(-x), 1, 1e-15, `symmetry at ${x}`);
    assert.ok(c >= prev, `monotone at ${x}`);
    prev = c;
  }
  assert.equal(normCdf(-40), 0);
  assert.equal(normCdf(40), 1);
});

test("black76 matches independent Python reference values", () => {
  const Y = DAYS_PER_YEAR;
  const cases = [
    ["atm call", ["call", 370, 370, 60 / Y, 0.05, 0.21], { price: 14.939852042008686, delta: 0.5142718989514653, gamma: 0.01038421110037192, vegaPerVolPt: 0.710799249820458, thetaPerDay: -0.12197412911860717 }],
    ["atm put", ["put", 370, 370, 60 / Y, 0.05, 0.21], { price: 14.939852042008686, delta: -0.4738939204595499, gamma: 0.01038421110037192, vegaPerVolPt: 0.710799249820458, thetaPerDay: -0.12197412911860717 }],
    ["deep itm call", ["call", 370, 260, 60 / Y, 0.05, 0.21], { price: 108.70053650610939, delta: 0.9879310830439552, gamma: 2.3193518664549992e-5, vegaPerVolPt: 0.0015875963525884469, thetaPerDay: 0.021304155894512178 }],
    ["deep otm call", ["call", 370, 560, 60 / Y, 0.05, 0.21], { price: 0.0002698604413778896, delta: 3.220468086425824e-5, gamma: 3.583830358022745e-6, vegaPerVolPt: 0.0002453131880066569, thetaPerDay: -4.02221414999588e-5 }],
    ["deep otm put", ["put", 370, 260, 60 / Y, 0.05, 0.21], { price: 0.002296370897744791, delta: -0.00023473636706001358, gamma: 2.3193518664549992e-5, vegaPerVolPt: 0.0015875963525884469, thetaPerDay: -0.00026509497928756814 }],
    ["short T call", ["call", 370, 375, 2 / Y, 0.05, 0.21], { price: 0.96611248047283, delta: 0.2393352626128843, gamma: 0.04483445748276576, vegaPerVolPt: 0.10229728715651053, thetaPerDay: -0.5670044826283109 }],
    ["high vol put", ["put", 370, 400, 30 / Y, 0.05, 1.2], { price: 78.77135082665535, delta: -0.48960735906501496, gamma: 0.0025882457999907376, vegaPerVolPt: 0.5061869285981886, thetaPerDay: -1.0055819795383059 }],
  ];
  for (const [name, args, expected] of cases) {
    const got = black76(...args);
    for (const key of ["price", "delta", "gamma", "vegaPerVolPt", "thetaPerDay"]) {
      close(got[key], expected[key], 1e-9, `${name} ${key}`);
    }
  }
});

test("put-call parity holds over a grid", () => {
  const F = 370;
  const r = 0.05;
  for (const K of [200, 260, 330, 370, 371.5, 420, 560, 700]) {
    for (const days of [0.5, 1, 5, 20, 60, 120, 252, 500]) {
      for (const sigma of [0.01, 0.1, 0.21, 0.5, 1.2, 2.5]) {
        const T = days / DAYS_PER_YEAR;
        const c = black76("call", F, K, T, r, sigma).price;
        const p = black76("put", F, K, T, r, sigma).price;
        close(c - p, Math.exp(-r * T) * (F - K), 1e-9, `parity K=${K} days=${days} sigma=${sigma}`);
      }
    }
  }
});

test("greeks match finite differences", () => {
  const r = 0.05;
  for (const type of ["call", "put"]) {
    for (const [F, K, days, sigma] of [
      [370, 370, 60, 0.21],
      [370, 330, 30, 0.25],
      [370, 420, 90, 0.18],
      [370, 380, 3, 0.3],
      [370, 300, 60, 1.0],
    ]) {
      const T = days / DAYS_PER_YEAR;
      const g = black76(type, F, K, T, r, sigma);
      const p = (f, s) => black76(type, f, K, T, r, s).price;
      const hF = 0.01;
      const hS = 1e-5;
      const fdDelta = (p(F + hF, sigma) - p(F - hF, sigma)) / (2 * hF);
      const fdGamma = (p(F + hF, sigma) - 2 * p(F, sigma) + p(F - hF, sigma)) / (hF * hF);
      const fdVega = (p(F, sigma + hS) - p(F, sigma - hS)) / (2 * hS) / 100;
      const label = `${type} F=${F} K=${K} days=${days} sigma=${sigma}`;
      close(g.delta, fdDelta, 1e-7, `${label} delta`);
      close(g.gamma, fdGamma, 1e-5, `${label} gamma`);
      close(g.vegaPerVolPt, fdVega, 1e-7, `${label} vegaPerVolPt`);
    }
  }
});

test("thetaPerDay is price one trading day later minus price now", () => {
  const T = 45 / DAYS_PER_YEAR;
  for (const type of ["call", "put"]) {
    const now = black76(type, 370, 360, T, 0.05, 0.22);
    const later = black76(type, 370, 360, T - 1 / DAYS_PER_YEAR, 0.05, 0.22);
    close(now.thetaPerDay, later.price - now.price, 1e-12, `${type} thetaPerDay`);
  }
});

test("thetaPerDay inside the last day goes to discounted intrinsic", () => {
  const T = 0.5 / DAYS_PER_YEAR;
  const g = black76("call", 370, 360, T, 0.05, 0.22);
  close(g.thetaPerDay, 10 - g.price, 1e-12);
  const otm = black76("put", 370, 360, T, 0.05, 0.22);
  close(otm.thetaPerDay, -otm.price, 1e-12);
});

test("T <= 0 returns intrinsic with zero gamma, vegaPerVolPt and thetaPerDay", () => {
  for (const T of [0, -0.01]) {
    const itmCall = black76("call", 370, 360, T, 0.05, 0.21);
    assert.deepEqual(itmCall, { price: 10, delta: 1, gamma: 0, vegaPerVolPt: 0, thetaPerDay: 0 });
    const otmCall = black76("call", 370, 380, T, 0.05, 0.21);
    assert.deepEqual(otmCall, { price: 0, delta: 0, gamma: 0, vegaPerVolPt: 0, thetaPerDay: 0 });
    const itmPut = black76("put", 370, 380, T, 0.05, 0.21);
    assert.deepEqual(itmPut, { price: 10, delta: -1, gamma: 0, vegaPerVolPt: 0, thetaPerDay: 0 });
    const otmPut = black76("put", 370, 360, T, 0.05, 0.21);
    assert.deepEqual(otmPut, { price: 0, delta: 0, gamma: 0, vegaPerVolPt: 0, thetaPerDay: 0 });
  }
});

test("sigma <= 0 with T > 0 returns discounted intrinsic and delta of +-DF", () => {
  const T = 60 / DAYS_PER_YEAR;
  const df = Math.exp(-0.05 * T);
  for (const sigma of [0, -0.1]) {
    const call = black76("call", 370, 360, T, 0.05, sigma);
    close(call.price, df * 10, 1e-12, "call price");
    close(call.delta, df, 1e-15, "call delta");
    assert.equal(call.gamma, 0);
    assert.equal(call.vegaPerVolPt, 0);
    const later = Math.exp(-0.05 * (T - 1 / DAYS_PER_YEAR)) * 10;
    close(call.thetaPerDay, later - df * 10, 1e-12, "call thetaPerDay");
    const put = black76("put", 370, 380, T, 0.05, sigma);
    close(put.price, df * 10, 1e-12, "put price");
    close(put.delta, -df, 1e-15, "put delta");
    assert.equal(black76("put", 370, 360, T, 0.05, sigma).delta, 0);
    assert.equal(black76("call", 370, 380, T, 0.05, sigma).delta, 0);
  }
});

test("edge-case delta is 0 exactly at the money", () => {
  for (const [T, sigma] of [[0, 0.2], [60 / DAYS_PER_YEAR, 0]]) {
    assert.equal(black76("call", 370, 370, T, 0.05, sigma).delta, 0);
    assert.equal(black76("put", 370, 370, T, 0.05, sigma).delta, 0);
    assert.equal(black76("call", 370, 370, T, 0.05, sigma).price, 0);
  }
});

test("black76 rejects an unknown option type", () => {
  assert.throws(() => black76("straddle", 370, 370, 0.2, 0.05, 0.2), /option type/);
});

test("roundToTick survives float error", () => {
  assert.notEqual(1.15 / 0.05, 23);
  assert.notEqual(4.35 / 0.05, 87);
  assert.notEqual(14.825 / 0.05, 296.5);
  assert.notEqual(0.1 + 0.2, 0.3);
  for (let k = 0; k < 4000; k++) {
    const x = Number((k * 0.05).toFixed(2));
    for (const mode of ["down", "up", "nearest"]) assert.equal(roundToTick(x, 0.05, mode), x, `${x} ${mode}`);
  }
  assert.equal(roundToTick(14.85, 0.05, "down"), 14.85);
  assert.equal(roundToTick(14.85, 0.05, "up"), 14.85);
  assert.equal(roundToTick(14.85, 0.05, "nearest"), 14.85);
  assert.equal(roundToTick(0.1 + 0.2, 0.05, "down"), 0.3);
  assert.equal(roundToTick(0.1 + 0.2, 0.05, "up"), 0.3);
  assert.equal(roundToTick(1.15, 0.05, "down"), 1.15);
  assert.equal(roundToTick(4.35, 0.05, "up"), 4.35);
  assert.equal(roundToTick(370.25, 0.25, "down"), 370.25);
});

test("roundToTick rounds in the requested direction", () => {
  assert.equal(roundToTick(14.87, 0.05, "down"), 14.85);
  assert.equal(roundToTick(14.87, 0.05, "up"), 14.9);
  assert.equal(roundToTick(14.87, 0.05, "nearest"), 14.85);
  assert.equal(roundToTick(14.88, 0.05, "nearest"), 14.9);
  assert.equal(roundToTick(0.01, 0.05, "down"), 0);
  assert.equal(roundToTick(0.01, 0.05, "up"), 0.05);
  assert.equal(roundToTick(-0.12, 0.05, "down"), -0.15);
  assert.equal(roundToTick(-0.12, 0.05, "up"), -0.1);
  assert.equal(roundToTick(-0.02, 0.05, "up"), 0);
  assert.ok(Object.is(roundToTick(-0.02, 0.05, "up"), 0));
  assert.equal(roundToTick(0, 0.05, "nearest"), 0);
});

test("roundToTick nearest breaks half-tick ties upward", () => {
  assert.equal(roundToTick(14.825, 0.05, "nearest"), 14.85);
  assert.equal(roundToTick(-14.825, 0.05, "nearest"), -14.8);
  assert.equal(roundToTick(0.025, 0.05, "nearest"), 0.05);
  assert.equal(roundToTick(-0.025, 0.05, "nearest"), 0);
  assert.equal(roundToTick(1.0625, 0.125, "nearest"), 1.125);
});

test("roundToTick rejects bad input", () => {
  assert.throws(() => roundToTick(1, 0, "down"), /tick/);
  assert.throws(() => roundToTick(1, -0.05, "down"), /tick/);
  assert.throws(() => roundToTick(1, 0.05, "sideways"), /mode/);
  assert.throws(() => roundToTick(Number.NaN, 0.05, "down"), /finite/);
  assert.throws(() => roundToTick(Infinity, 0.05, "down"), /finite/);
});

test("toEighths formats reduced fractions", () => {
  assert.equal(toEighths(14.875), "14 7/8");
  assert.equal(toEighths(14.5), "14 1/2");
  assert.equal(toEighths(14.25), "14 1/4");
  assert.equal(toEighths(14.75), "14 3/4");
  assert.equal(toEighths(14), "14");
  assert.equal(toEighths(0), "0");
  assert.equal(toEighths(0.375), "3/8");
  assert.equal(toEighths(-2.125), "-2 1/8");
  assert.equal(toEighths(-0.5), "-1/2");
});

test("toEighths rounds non-eighth values to the nearest eighth", () => {
  assert.equal(toEighths(14.85), "14 7/8");
  assert.equal(toEighths(14.8), "14 3/4");
  assert.equal(toEighths(14.05), "14");
  assert.equal(toEighths(14.0625), "14 1/8");
  assert.equal(toEighths(-14.0625), "-14");
  assert.equal(toEighths(0.04), "0");
  assert.equal(toEighths(-0.04), "0");
});

test("eighths round-trip", () => {
  for (let k = -80; k <= 200; k++) {
    const x = k / 8;
    assert.equal(fromEighths(toEighths(x)), x, `k=${k}`);
  }
});

test("fromEighths parses mixed, bare and whole values", () => {
  assert.equal(fromEighths("14 7/8"), 14.875);
  assert.equal(fromEighths("14 4/8"), 14.5);
  assert.equal(fromEighths("  14   1/2 "), 14.5);
  assert.equal(fromEighths("3/8"), 0.375);
  assert.equal(fromEighths("14"), 14);
  assert.equal(fromEighths("-2 1/8"), -2.125);
  assert.equal(fromEighths("-3/4"), -0.75);
  assert.ok(Object.is(fromEighths("-0"), 0));
});

test("fromEighths rejects malformed strings", () => {
  for (const bad of ["", "abc", "14.5", "14 8/8", "14 0/8", "14 1/3", "1/16", "14 7/", "/8", "14 7/8 1", "--1"]) {
    assert.throws(() => fromEighths(bad), Error, `"${bad}"`);
  }
  assert.throws(() => fromEighths(14.5), /string/);
});
