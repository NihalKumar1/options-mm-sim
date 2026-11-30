export const DAYS_PER_YEAR = 252;

const ERF_A = [3.16112374387056560e0, 1.13864154151050156e2, 3.77485237685302021e2, 3.20937758913846947e3, 1.85777706184603153e-1];
const ERF_B = [2.36012909523441209e1, 2.44024637934444173e2, 1.28261652607737228e3, 2.84423683343917062e3];
const ERF_C = [
  5.64188496988670089e-1, 8.88314979438837594e0, 6.61191906371416295e1, 2.98635138197400131e2,
  8.81952221241769090e2, 1.71204761263407058e3, 2.05107837782607147e3, 1.23033935479799725e3,
  2.15311535474403846e-8,
];
const ERF_D = [
  1.57449261107098347e1, 1.17693950891312499e2, 5.37181101862009858e2, 1.62138957456669019e3,
  3.29079923573345963e3, 4.36261909014324716e3, 3.43936767414372164e3, 1.23033935480374942e3,
];
const ERF_P = [3.05326634961232344e-1, 3.60344899949804439e-1, 1.25781726111229246e-1, 1.60837851487422766e-2, 6.58749161529837803e-4, 1.63153871373020978e-2];
const ERF_Q = [2.56852019228982242e0, 1.87295284992346725e0, 5.27905102951428412e-1, 6.05183413124413191e-2, 2.33520497626869185e-3];
const INV_SQRT_PI = 5.6418958354775628695e-1;
const INV_SQRT_2PI = 0.3989422804014327;
const ERFC_XBIG = 26.543;

function scaledTail(y, value) {
  const ysq = Math.trunc(y * 16) / 16;
  const del = (y - ysq) * (y + ysq);
  return Math.exp(-ysq * ysq) * Math.exp(-del) * value;
}

function erfc(x) {
  const y = Math.abs(x);
  if (y <= 0.46875) {
    const ysq = y * y;
    let num = ERF_A[4] * ysq;
    let den = ysq;
    for (let i = 0; i < 3; i++) {
      num = (num + ERF_A[i]) * ysq;
      den = (den + ERF_B[i]) * ysq;
    }
    return 1 - (x * (num + ERF_A[3])) / (den + ERF_B[3]);
  }
  let tail;
  if (y <= 4) {
    let num = ERF_C[8] * y;
    let den = y;
    for (let i = 0; i < 7; i++) {
      num = (num + ERF_C[i]) * y;
      den = (den + ERF_D[i]) * y;
    }
    tail = scaledTail(y, (num + ERF_C[7]) / (den + ERF_D[7]));
  } else if (y >= ERFC_XBIG) {
    tail = 0;
  } else {
    const ysq = 1 / (y * y);
    let num = ERF_P[5] * ysq;
    let den = ysq;
    for (let i = 0; i < 4; i++) {
      num = (num + ERF_P[i]) * ysq;
      den = (den + ERF_Q[i]) * ysq;
    }
    const r = (ysq * (num + ERF_P[4])) / (den + ERF_Q[4]);
    tail = scaledTail(y, (INV_SQRT_PI - r) / y);
  }
  return x < 0 ? 2 - tail : tail;
}

export function normCdf(x) {
  return 0.5 * erfc(-x / Math.SQRT2);
}

export function normPdf(x) {
  return INV_SQRT_2PI * Math.exp(-0.5 * x * x);
}

function checkType(type) {
  if (type !== "call" && type !== "put") {
    throw new Error(`option type must be "call" or "put", got ${type}`);
  }
}

function intrinsic(type, F, K) {
  return type === "call" ? Math.max(F - K, 0) : Math.max(K - F, 0);
}

export function tYearsFromDays(days) {
  if (!Number.isFinite(days)) throw new Error(`tYearsFromDays: days must be finite, got ${days}`);
  return days / DAYS_PER_YEAR;
}

function priceOnly(type, F, K, tYears, r, volDecimal) {
  if (tYears <= 0 || volDecimal <= 0) {
    return Math.exp(-r * Math.max(tYears, 0)) * intrinsic(type, F, K);
  }
  const df = Math.exp(-r * tYears);
  const sd = volDecimal * Math.sqrt(tYears);
  const d1 = (Math.log(F / K) + 0.5 * volDecimal * volDecimal * tYears) / sd;
  const d2 = d1 - sd;
  if (type === "call") {
    return df * (F * normCdf(d1) - K * normCdf(d2));
  }
  return df * (K * normCdf(-d2) - F * normCdf(-d1));
}

export function black76(type, F, K, tYears, r, volDecimal) {
  checkType(type);
  const price = priceOnly(type, F, K, tYears, r, volDecimal);
  const thetaPerDay = priceOnly(type, F, K, tYears - 1 / DAYS_PER_YEAR, r, volDecimal) - price;
  if (tYears <= 0 || volDecimal <= 0) {
    const df = Math.exp(-r * Math.max(tYears, 0));
    let delta = 0;
    if (type === "call" && F > K) delta = df;
    if (type === "put" && F < K) delta = -df;
    return { price, delta, gamma: 0, vegaPerVolPt: 0, thetaPerDay };
  }
  const df = Math.exp(-r * tYears);
  const sqrtT = Math.sqrt(tYears);
  const sd = volDecimal * sqrtT;
  const d1 = (Math.log(F / K) + 0.5 * volDecimal * volDecimal * tYears) / sd;
  const pdf = normPdf(d1);
  const delta = type === "call" ? df * normCdf(d1) : -df * normCdf(-d1);
  const gamma = (df * pdf) / (F * sd);
  const vegaPerVolPt = (df * F * pdf * sqrtT) / 100;
  return { price, delta, gamma, vegaPerVolPt, thetaPerDay };
}

function clean(x) {
  const v = Math.round(x * 1e10) / 1e10;
  return v === 0 ? 0 : v;
}

export function roundToTick(x, tick, mode) {
  if (!Number.isFinite(x)) throw new Error(`roundToTick: value must be finite, got ${x}`);
  if (!Number.isFinite(tick) || tick <= 0) throw new Error(`roundToTick: tick must be positive, got ${tick}`);
  let n = x / tick;
  const nearestHalf = Math.round(n * 2) / 2;
  if (Math.abs(n - nearestHalf) < 1e-9) n = nearestHalf;
  let k;
  if (mode === "down") k = Math.floor(n);
  else if (mode === "up") k = Math.ceil(n);
  else if (mode === "nearest") k = Math.floor(n + 0.5);
  else throw new Error(`roundToTick: mode must be "down", "up" or "nearest", got ${mode}`);
  return clean(k * tick);
}

function gcd(a, b) {
  return b === 0 ? a : gcd(b, a % b);
}

export function toEighths(x) {
  const eighths = Math.round(roundToTick(x, 0.125, "nearest") * 8);
  const sign = eighths < 0 ? "-" : "";
  const abs = Math.abs(eighths);
  const whole = Math.floor(abs / 8);
  const num = abs % 8;
  if (num === 0) return `${sign}${whole}`;
  const g = gcd(num, 8);
  const frac = `${num / g}/${8 / g}`;
  return whole === 0 ? `${sign}${frac}` : `${sign}${whole} ${frac}`;
}

const EIGHTHS_PATTERN = /^\s*(-)?\s*(?:(\d+)(?:\s+(\d+)\/(\d+))?|(\d+)\/(\d+))\s*$/;

export function fromEighths(str) {
  if (typeof str !== "string") throw new Error(`fromEighths: expected a string, got ${typeof str}`);
  const match = EIGHTHS_PATTERN.exec(str);
  if (!match) throw new Error(`fromEighths: cannot parse "${str}"`);
  const [, minus, wholeStr, mixedNum, mixedDen, bareNum, bareDen] = match;
  const whole = wholeStr === undefined ? 0 : Number(wholeStr);
  const numStr = mixedNum ?? bareNum;
  const denStr = mixedDen ?? bareDen;
  let frac = 0;
  if (numStr !== undefined) {
    const num = Number(numStr);
    const den = Number(denStr);
    if (den !== 2 && den !== 4 && den !== 8) throw new Error(`fromEighths: denominator must be 2, 4 or 8 in "${str}"`);
    if (num <= 0 || num >= den) throw new Error(`fromEighths: numerator must be between 1 and ${den - 1} in "${str}"`);
    frac = num / den;
  }
  const value = whole + frac;
  return minus && value !== 0 ? -value : value;
}
