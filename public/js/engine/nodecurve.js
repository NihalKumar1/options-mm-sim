import { volDecimalAt } from "./volcurve.js";

export const NODES = [
  { id: "p5", label: "5Δ P", type: "put", deltaAbs: 0.05, d1: 1.6448536269514722 },
  { id: "p20", label: "20Δ P", type: "put", deltaAbs: 0.2, d1: 0.8416212335729143 },
  { id: "p40", label: "40Δ P", type: "put", deltaAbs: 0.4, d1: 0.2533471031357997 },
  { id: "c40", label: "40Δ C", type: "call", deltaAbs: 0.4, d1: -0.2533471031357997 },
  { id: "c20", label: "20Δ C", type: "call", deltaAbs: 0.2, d1: -0.8416212335729143 },
  { id: "c5", label: "5Δ C", type: "call", deltaAbs: 0.05, d1: -1.6448536269514722 },
];

export const NODE_COUNT = NODES.length;
export const SKEW_MONEYNESS_UNIT = 0.1;
const INNER = [2, 3];
const INIT_PASSES = 4;
const VOL_FLOOR_PTS = 1.0;

function requireNodes(nodeVolPts) {
  if (!Array.isArray(nodeVolPts) || nodeVolPts.length !== NODE_COUNT || !nodeVolPts.every(Number.isFinite)) {
    throw new Error(`nodeVolPts must be an array of ${NODE_COUNT} finite numbers, got ${JSON.stringify(nodeVolPts)}`);
  }
}

function requireTYears(tYears) {
  if (!Number.isFinite(tYears) || tYears <= 0) throw new Error(`tYears must be a positive number, got ${tYears}`);
}

export function placementVolDecimal(nodeVolPts) {
  const meanPts = (nodeVolPts[INNER[0]] + nodeVolPts[INNER[1]]) / 2;
  return Math.max(meanPts, VOL_FLOOR_PTS) / 100;
}

function logMoneynessAt(volDecimal, tYears) {
  const sdev = volDecimal * Math.sqrt(tYears);
  return NODES.map((node) => (sdev * sdev) / 2 - node.d1 * sdev);
}

export function nodeLogMoneyness(nodeVolPts, tYears) {
  requireNodes(nodeVolPts);
  requireTYears(tYears);
  return logMoneynessAt(placementVolDecimal(nodeVolPts), tYears);
}

export function nodeStrikes(nodeVolPts, F, tYears) {
  return nodeLogMoneyness(nodeVolPts, tYears).map((x) => F * Math.exp(x));
}

function secants(xs, ys) {
  return xs.slice(1).map((x, k) => (ys[k + 1] - ys[k]) / (x - xs[k]));
}

function pchipSlopes(xs, slopes) {
  const n = xs.length;
  const m = new Array(n);
  m[0] = slopes[0];
  m[n - 1] = slopes[n - 2];
  for (let k = 1; k < n - 1; k++) {
    const left = slopes[k - 1];
    const right = slopes[k];
    if (left * right <= 0) {
      m[k] = 0;
      continue;
    }
    const hLeft = xs[k] - xs[k - 1];
    const hRight = xs[k + 1] - xs[k];
    const wLeft = 2 * hRight + hLeft;
    const wRight = hRight + 2 * hLeft;
    m[k] = (wLeft + wRight) / (wLeft / left + wRight / right);
  }
  return m;
}

function hermite(x, x0, x1, y0, y1, m0, m1) {
  const h = x1 - x0;
  const t = (x - x0) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m0 + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * m1;
}

export function curvePtsAtLogMoneyness(xs, ys, x) {
  const n = xs.length;
  const slopes = secants(xs, ys);
  if (x <= xs[0]) return ys[0] + slopes[0] * (x - xs[0]);
  if (x >= xs[n - 1]) return ys[n - 1] + slopes[n - 2] * (x - xs[n - 1]);
  const m = pchipSlopes(xs, slopes);
  let k = 0;
  while (x > xs[k + 1]) k++;
  return hermite(x, xs[k], xs[k + 1], ys[k], ys[k + 1], m[k], m[k + 1]);
}

export function nodeCurve(nodeVolPts, tYears, volFloorPts = VOL_FLOOR_PTS) {
  const xs = nodeLogMoneyness(nodeVolPts, tYears);
  return (K, F) => Math.max(curvePtsAtLogMoneyness(xs, nodeVolPts, Math.log(K / F)), volFloorPts) / 100;
}

export function nodeVolDecimalAt(nodeVolPts, K, F, tYears, volFloorPts = VOL_FLOOR_PTS) {
  return nodeCurve(nodeVolPts, tYears, volFloorPts)(K, F);
}

export function atmVolPts(nodeVolPts, tYears) {
  return nodeVolDecimalAt(nodeVolPts, 1, 1, tYears) * 100;
}

export function nodesFromQuadratic(curvePts, tYears) {
  requireTYears(tYears);
  let volDecimal = Math.max(curvePts.atm, VOL_FLOOR_PTS) / 100;
  let nodeVolPts = [];
  for (let pass = 0; pass < INIT_PASSES; pass++) {
    nodeVolPts = logMoneynessAt(volDecimal, tYears).map((x) => volDecimalAt(curvePts, Math.exp(x), 1) * 100);
    volDecimal = placementVolDecimal(nodeVolPts);
  }
  return nodeVolPts;
}

export function steepenNodeBumpsPts(nodeVolPts, tYears, steepenSkewPts) {
  if (!Number.isFinite(steepenSkewPts)) throw new Error(`steepenSkewPts must be finite, got ${steepenSkewPts}`);
  return nodeLogMoneyness(nodeVolPts, tYears).map((x) => (-steepenSkewPts * x) / SKEW_MONEYNESS_UNIT);
}

export function steepenVolShiftPtsByStrike(nodeVolPts, tYears, F, strikes) {
  const bumps = steepenNodeBumpsPts(nodeVolPts, tYears, 1);
  const before = nodeCurve(nodeVolPts, tYears);
  const after = nodeCurve(nodeVolPts.map((pts, i) => pts + bumps[i]), tYears);
  return new Map(strikes.map((K) => [K, (after(K, F) - before(K, F)) * 100]));
}

export function bumpNode(nodeVolPts, node, deltaPts) {
  requireNodes(nodeVolPts);
  if (!Number.isInteger(node) || node < 0 || node >= NODE_COUNT) {
    throw new Error(`bumpNode: node must be a whole number from 0 to ${NODE_COUNT - 1}, got ${node}`);
  }
  if (!Number.isFinite(deltaPts)) throw new Error(`bumpNode: deltaPts must be finite, got ${deltaPts}`);
  return nodeVolPts.map((pts, i) => (i === node ? pts + deltaPts : pts));
}
