import { test } from "node:test";
import assert from "node:assert/strict";
import { normCdf, tYearsFromDays } from "../../public/js/engine/pricing.js";
import { volDecimalAt } from "../../public/js/engine/volcurve.js";
import {
  NODES,
  NODE_COUNT,
  placementVolDecimal,
  nodeLogMoneyness,
  nodeStrikes,
  curvePtsAtLogMoneyness,
  nodeVolDecimalAt,
  atmVolPts,
  nodesFromQuadratic,
  bumpNode,
  SKEW_MONEYNESS_UNIT,
  steepenNodeBumpsPts,
  steepenVolShiftPtsByStrike,
} from "../../public/js/engine/nodecurve.js";

const close = (a, b, tol, label = "") => assert.ok(Math.abs(a - b) <= tol, `${label} expected ${b}, got ${a} (tol ${tol})`);
const tYears = tYearsFromDays(60);
const F = 370;
const openVol = { atm: 21, skew: -3, curv: 0.8 };
const nodeVolPts = [28, 24, 21.6, 20.2, 19, 18.2];

test("there are 6 nodes: 5/20/40Δ puts then 40/20/5Δ calls, and d1 matches each delta", () => {
  assert.equal(NODE_COUNT, 6);
  assert.deepEqual(NODES.map((n) => n.label), ["5Δ P", "20Δ P", "40Δ P", "40Δ C", "20Δ C", "5Δ C"]);
  for (const node of NODES) {
    const forwardDeltaAbs = node.type === "call" ? normCdf(node.d1) : normCdf(-node.d1);
    close(forwardDeltaAbs, node.deltaAbs, 1e-7, node.label);
  }
});

test("unit: placement vol is the mean of the two 40Δ nodes, as a decimal", () => {
  close(placementVolDecimal(nodeVolPts), (21.6 + 20.2) / 200, 1e-15);
  assert.equal(placementVolDecimal([1, 1, -5, -5, 1, 1]), 0.01);
});

test("each node strike has its target forward delta at the placement vol", () => {
  const volDecimal = placementVolDecimal(nodeVolPts);
  const sdev = volDecimal * Math.sqrt(tYears);
  nodeStrikes(nodeVolPts, F, tYears).forEach((K, i) => {
    const d1 = (Math.log(F / K) + (sdev * sdev) / 2) / sdev;
    const deltaAbs = NODES[i].type === "call" ? normCdf(d1) : normCdf(-d1);
    close(deltaAbs, NODES[i].deltaAbs, 1e-7, NODES[i].label);
  });
});

test("node log-moneyness increases from the 5Δ put to the 5Δ call", () => {
  const xs = nodeLogMoneyness(nodeVolPts, tYears);
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i] > xs[i - 1]);
  assert.ok(xs[0] < 0 && xs[xs.length - 1] > 0);
});

test("node strikes move with F (sticky moneyness) and spread out as vol rises", () => {
  const at370 = nodeStrikes(nodeVolPts, 370, tYears);
  const at400 = nodeStrikes(nodeVolPts, 400, tYears);
  at370.forEach((K, i) => close(at400[i] / K, 400 / 370, 1e-12));
  const higher = nodeStrikes(nodeVolPts.map((v) => v + 5), 370, tYears);
  assert.ok(higher[0] < at370[0] && higher[5] > at370[5]);
});

test("the curve passes through every node", () => {
  nodeStrikes(nodeVolPts, F, tYears).forEach((K, i) => close(nodeVolDecimalAt(nodeVolPts, K, F, tYears) * 100, nodeVolPts[i], 1e-9));
});

test("PCHIP never overshoots: between two nodes the curve stays between their vols", () => {
  const spiky = [20, 20, 30, 20, 20, 20];
  const xs = nodeLogMoneyness(spiky, tYears);
  for (let k = 0; k < xs.length - 1; k++) {
    const lo = Math.min(spiky[k], spiky[k + 1]);
    const hi = Math.max(spiky[k], spiky[k + 1]);
    for (let j = 1; j < 20; j++) {
      const v = curvePtsAtLogMoneyness(xs, spiky, xs[k] + ((xs[k + 1] - xs[k]) * j) / 20);
      assert.ok(v >= lo - 1e-12 && v <= hi + 1e-12, `segment ${k}: ${v}`);
    }
  }
});

test("past the outer nodes the curve extends the last segment's slope linearly", () => {
  const xs = nodeLogMoneyness(nodeVolPts, tYears);
  const leftSlope = (nodeVolPts[1] - nodeVolPts[0]) / (xs[1] - xs[0]);
  const rightSlope = (nodeVolPts[5] - nodeVolPts[4]) / (xs[5] - xs[4]);
  close(curvePtsAtLogMoneyness(xs, nodeVolPts, xs[0] - 0.2), nodeVolPts[0] - 0.2 * leftSlope, 1e-9);
  close(curvePtsAtLogMoneyness(xs, nodeVolPts, xs[5] + 0.1), nodeVolPts[5] + 0.1 * rightSlope, 1e-9);
  const eps = 1e-7;
  close((curvePtsAtLogMoneyness(xs, nodeVolPts, xs[0] + eps) - nodeVolPts[0]) / eps, leftSlope, 1e-4, "slope is continuous at the 5Δ put");
});

test("unit: nodeVolDecimalAt returns decimals and applies the 1 vol point floor", () => {
  const v = nodeVolDecimalAt(nodeVolPts, F, F, tYears);
  assert.ok(v > 0.1 && v < 0.3);
  assert.equal(nodeVolDecimalAt([2, 1.5, 1.2, 1.1, 1.05, 1.01], 2000, F, tYears), 0.01);
  close(nodeVolDecimalAt(nodeVolPts, 2000, F, tYears, 15), 0.15, 1e-15);
});

test("unit: atmVolPts is the curve at K = F in vol points", () => {
  close(atmVolPts(nodeVolPts, tYears), nodeVolDecimalAt(nodeVolPts, F, F, tYears) * 100, 1e-12);
  assert.ok(atmVolPts(nodeVolPts, tYears) < 21.6 && atmVolPts(nodeVolPts, tYears) > 20.2);
});

test("nodesFromQuadratic samples the quadratic at the node strikes it implies", () => {
  const nodes = nodesFromQuadratic(openVol, tYears);
  assert.equal(nodes.length, NODE_COUNT);
  nodeStrikes(nodes, F, tYears).forEach((K, i) => close(nodes[i], volDecimalAt(openVol, K, F) * 100, 0.01, NODES[i].label));
  close(atmVolPts(nodes, tYears), 21, 0.01);
  assert.ok(nodes[0] > nodes[5], "negative skew: the 5Δ put carries more vol than the 5Δ call");
});

test("bumpNode moves one node and returns a new array; the bump is local to its neighbors", () => {
  const bumped = bumpNode(nodeVolPts, 4, 0.5);
  assert.notEqual(bumped, nodeVolPts);
  assert.deepEqual(nodeVolPts, [28, 24, 21.6, 20.2, 19, 18.2]);
  assert.deepEqual(bumped, [28, 24, 21.6, 20.2, 19.5, 18.2]);
  const Ks = nodeStrikes(nodeVolPts, F, tYears);
  close(nodeVolDecimalAt(bumped, Ks[1], F, tYears), nodeVolDecimalAt(nodeVolPts, Ks[1], F, tYears), 1e-15);
  close(nodeVolDecimalAt(bumped, (Ks[0] + Ks[1]) / 2, F, tYears), nodeVolDecimalAt(nodeVolPts, (Ks[0] + Ks[1]) / 2, F, tYears), 1e-15);
});

test("bad inputs throw", () => {
  assert.throws(() => bumpNode(nodeVolPts, 6, 1), /node/);
  assert.throws(() => bumpNode(nodeVolPts, 1.5, 1), /node/);
  assert.throws(() => bumpNode(nodeVolPts, 0, Number.NaN), /deltaPts/);
  assert.throws(() => nodeLogMoneyness([1, 2, 3], tYears), /6 finite/);
  assert.throws(() => nodeLogMoneyness(nodeVolPts, 0), /tYears/);
  assert.throws(() => nodesFromQuadratic(openVol, Number.NaN), /tYears/);
});

test("steepenNodeBumpsPts moves node i by −s · x_i / SKEW_MONEYNESS_UNIT: puts up, calls down, linear in s", () => {
  assert.equal(SKEW_MONEYNESS_UNIT, 0.1);
  const xs = nodeLogMoneyness(nodeVolPts, tYears);
  const bumps = steepenNodeBumpsPts(nodeVolPts, tYears, 0.1);
  bumps.forEach((b, i) => close(b, (-0.1 * xs[i]) / 0.1, 1e-12, NODES[i].label));
  bumps.forEach((b, i) => assert.ok(NODES[i].type === "put" ? b > 0 : b < 0, `${NODES[i].label} bump ${b}`));
  assert.ok(Math.abs(bumps[0]) > Math.abs(bumps[1]) && Math.abs(bumps[1]) > Math.abs(bumps[2]));
  assert.ok(Math.abs(bumps[5]) > Math.abs(bumps[4]) && Math.abs(bumps[4]) > Math.abs(bumps[3]));
  steepenNodeBumpsPts(nodeVolPts, tYears, -0.3).forEach((b, i) => close(b, -3 * bumps[i], 1e-12));
  assert.throws(() => steepenNodeBumpsPts(nodeVolPts, tYears, Number.NaN), /finite/);
});

test("unit: a 1.0 skew-point steepen moves the curve about 1 vol pt at ln(K/F) = −0.1, −1 at +0.1, and barely moves ATM", () => {
  const bumps = steepenNodeBumpsPts(nodeVolPts, tYears, 1);
  const bumped = nodeVolPts.map((pts, i) => pts + bumps[i]);
  const shiftPtsAt = (x) => (nodeVolDecimalAt(bumped, F * Math.exp(x), F, tYears) - nodeVolDecimalAt(nodeVolPts, F * Math.exp(x), F, tYears)) * 100;
  close(shiftPtsAt(-0.1), 1, 0.1, "x = −0.1");
  close(shiftPtsAt(0.1), -1, 0.1, "x = +0.1");
  close(atmVolPts(bumped, tYears), atmVolPts(nodeVolPts, tYears), 0.05, "ATM");
});

test("steepenVolShiftPtsByStrike gives the vol-point curve change per strike for a 1.0 skew-point steepen", () => {
  const strikes = [330, 350, 370, 390, 410];
  const shifts = steepenVolShiftPtsByStrike(nodeVolPts, tYears, F, strikes);
  const bumps = steepenNodeBumpsPts(nodeVolPts, tYears, 1);
  const bumped = nodeVolPts.map((pts, i) => pts + bumps[i]);
  for (const K of strikes) close(shifts.get(K), (nodeVolDecimalAt(bumped, K, F, tYears) - nodeVolDecimalAt(nodeVolPts, K, F, tYears)) * 100, 1e-12, `K ${K}`);
  assert.ok(shifts.get(330) > 0 && shifts.get(410) < 0);
});
