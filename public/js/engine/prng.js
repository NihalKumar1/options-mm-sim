const UINT32 = 4294967296;
const WARM_UP_DRAWS = 15;
const POISSON_MAX_LAMBDA = 50;

function cyrb128(str) {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

function sfc32(a, b, c, d) {
  return function next() {
    a >>>= 0;
    b >>>= 0;
    c >>>= 0;
    d >>>= 0;
    let t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return t >>> 0;
  };
}

export function hashString(str) {
  if (typeof str !== "string") throw new Error(`hashString: expected a string, got ${typeof str}`);
  return cyrb128(str).map((h) => h.toString(16).padStart(8, "0")).join("");
}

export function createRng(seedString) {
  if (typeof seedString !== "string" || seedString === "") {
    throw new Error(`createRng: seed must be a non-empty string, got ${seedString}`);
  }
  const next = sfc32(...cyrb128(seedString));
  for (let i = 0; i < WARM_UP_DRAWS; i++) next();
  let cachedNormal = null;

  function uniform() {
    return next() / UINT32;
  }

  function normal() {
    if (cachedNormal !== null) {
      const z = cachedNormal;
      cachedNormal = null;
      return z;
    }
    const u1 = 1 - uniform();
    const u2 = uniform();
    const radius = Math.sqrt(-2 * Math.log(u1));
    cachedNormal = radius * Math.sin(2 * Math.PI * u2);
    return radius * Math.cos(2 * Math.PI * u2);
  }

  function int(lo, hi) {
    if (!Number.isInteger(lo) || !Number.isInteger(hi)) throw new Error(`int: bounds must be integers, got ${lo}, ${hi}`);
    if (lo > hi) throw new Error(`int: lo ${lo} is above hi ${hi}`);
    return lo + Math.floor(uniform() * (hi - lo + 1));
  }

  function poisson(lambda) {
    if (!Number.isFinite(lambda) || lambda < 0) throw new Error(`poisson: lambda must be finite and >= 0, got ${lambda}`);
    if (lambda > POISSON_MAX_LAMBDA) throw new Error(`poisson: lambda must be <= ${POISSON_MAX_LAMBDA}, got ${lambda}`);
    if (lambda === 0) return 0;
    const limit = Math.exp(-lambda);
    let k = 0;
    let p = uniform();
    while (p > limit) {
      k++;
      p *= uniform();
    }
    return k;
  }

  function weightedChoice(items, weights) {
    if (!Array.isArray(items) || !Array.isArray(weights) || items.length === 0 || items.length !== weights.length) {
      throw new Error("weightedChoice: items and weights must be non-empty arrays of the same length");
    }
    let total = 0;
    for (const w of weights) {
      if (!Number.isFinite(w) || w < 0) throw new Error(`weightedChoice: weights must be finite and >= 0, got ${w}`);
      total += w;
    }
    if (total <= 0) throw new Error("weightedChoice: weights must not all be zero");
    const target = uniform() * total;
    let cumulative = 0;
    for (let i = 0; i < items.length; i++) {
      cumulative += weights[i];
      if (target < cumulative) return items[i];
    }
    for (let i = items.length - 1; i >= 0; i--) if (weights[i] > 0) return items[i];
    return items[items.length - 1];
  }

  function fork(label) {
    if (typeof label !== "string" || label === "") throw new Error(`fork: label must be a non-empty string, got ${label}`);
    return createRng(`${seedString}/${label}`);
  }

  return { uniform, normal, int, poisson, weightedChoice, fork };
}
