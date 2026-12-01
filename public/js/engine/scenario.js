import { createRng } from "./prng.js";
import { parseSeed } from "./seed.js";
import { roundToTick } from "./pricing.js";
import { validateScenario } from "./validate.js";

export { validateScenario };

export const ENGINE_VERSION = 4;

const STEP_KEYS = new Set(["step", "fromStep"]);
const EXEMPT_PATHS = new Set(["flow.sizeDist"]);
const RANGE_KEYS = new Set(["min", "max", "tick"]);
const WAYPOINT_REF = /^waypoint(\d+)$/;
const NICE_STRIKE_STEPS = [1, 2, 2.5, 5, 10, 20, 25, 50, 100];

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isRange(value) {
  return isPlainObject(value) && "min" in value && "max" in value && Object.keys(value).every((key) => RANGE_KEYS.has(key));
}

function isChoice(value) {
  return isPlainObject(value) && Object.keys(value).length === 1 && "choice" in value;
}

function drawChoice(value, path, rng, fail) {
  const options = value.choice;
  if (!Array.isArray(options) || options.length === 0) fail(`${path}: choice must be a non-empty array`);
  return options[rng.int(0, options.length - 1)];
}

function onGrid(x, tick) {
  const n = x / tick;
  return Math.abs(n - Math.round(n)) < 1e-9;
}

function drawRange(range, path, key, rng, fail) {
  const { min, max, tick } = range;
  if (!Number.isFinite(min) || !Number.isFinite(max)) fail(`${path}: min and max must be finite numbers`);
  if (min > max) fail(`${path}: min ${min} is above max ${max}`);
  if (STEP_KEYS.has(key)) {
    if (!Number.isInteger(min) || !Number.isInteger(max)) fail(`${path}: a step range needs whole-number min and max`);
    if (tick !== undefined) fail(`${path}: a step range cannot have a tick`);
    return rng.int(min, max);
  }
  const raw = min + rng.uniform() * (max - min);
  if (tick === undefined) return raw;
  if (!Number.isFinite(tick) || tick <= 0) fail(`${path}: tick must be a positive number, got ${tick}`);
  if (!onGrid(min, tick) || !onGrid(max, tick)) fail(`${path}: min and max must be multiples of tick ${tick}`);
  return Math.min(max, Math.max(min, roundToTick(raw, tick, "nearest")));
}

function resolveRanges(value, path, key, rng, fail) {
  if (isChoice(value)) return resolveRanges(drawChoice(value, path, rng, fail), path, key, rng, fail);
  if (isRange(value) && !EXEMPT_PATHS.has(path)) return drawRange(value, path, key, rng, fail);
  if (Array.isArray(value)) return value.map((item, i) => resolveRanges(item, `${path}[${i}]`, null, rng, fail));
  if (isPlainObject(value)) {
    const out = {};
    for (const [childKey, child] of Object.entries(value)) {
      out[childKey] = resolveRanges(child, path ? `${path}.${childKey}` : childKey, childKey, rng, fail);
    }
    return out;
  }
  return value;
}

function resolveRefs(value, path, key, waypointSteps, fail) {
  if (STEP_KEYS.has(key) && typeof value === "string") {
    const match = WAYPOINT_REF.exec(value);
    if (!match) fail(`${path}: unknown step reference "${value}"`);
    const index = Number(match[1]);
    if (index >= waypointSteps.length) fail(`${path}: "${value}" refers to a waypoint that doesn't exist`);
    return waypointSteps[index];
  }
  if (Array.isArray(value)) return value.map((item, i) => resolveRefs(item, `${path}[${i}]`, null, waypointSteps, fail));
  if (isPlainObject(value)) {
    const out = {};
    for (const [childKey, child] of Object.entries(value)) {
      out[childKey] = resolveRefs(child, path ? `${path}.${childKey}` : childKey, childKey, waypointSteps, fail);
    }
    return out;
  }
  return value;
}

function nearestNiceStep(raw) {
  let best = NICE_STRIKE_STEPS[0];
  for (const step of NICE_STRIKE_STEPS) {
    if (Math.abs(step - raw) < Math.abs(best - raw)) best = step;
  }
  return best;
}

function clean(x) {
  return Math.round(x * 1e10) / 1e10;
}

function deriveStrikes(options, F0, fail) {
  const { strikeStepPct, numStrikes } = options;
  if (!Number.isFinite(strikeStepPct) || strikeStepPct <= 0) fail(`options.strikeStepPct must be a positive number, got ${strikeStepPct}`);
  if (!Number.isInteger(numStrikes) || numStrikes < 3 || numStrikes % 2 === 0) {
    fail(`options.numStrikes must be an odd whole number >= 3, got ${numStrikes}`);
  }
  if (!Number.isFinite(F0) || F0 <= 0) fail(`underlying.F0 must be a positive number, got ${F0}`);
  const strikeStep = nearestNiceStep(F0 * strikeStepPct);
  const below = roundToTick(F0, strikeStep, "down");
  const above = roundToTick(F0, strikeStep, "up");
  const center = F0 - below <= above - F0 ? below : above;
  const half = (numStrikes - 1) / 2;
  const strikeMin = clean(center - half * strikeStep);
  const strikeMax = clean(center + half * strikeStep);
  if (strikeMin <= 0) fail(`the lowest strike would be ${strikeMin}; lower numStrikes or strikeStepPct`);
  return { ...options, strikeMin, strikeMax, strikeStep };
}

function withWaypointDefaults(waypoints) {
  return waypoints.map((w) => ({ ...w, dAtm: w.dAtm ?? 0, dSkew: w.dSkew ?? 0, dCurv: w.dCurv ?? 0 }));
}

function checkTemplates(templates) {
  if (!Array.isArray(templates) || templates.length === 0) throw new Error("generateScenario: templates must be a non-empty array");
  templates.forEach((template, i) => {
    if (!isPlainObject(template)) throw new Error(`generateScenario: template #${i} is not an object`);
    if (typeof template.id !== "string" || template.id === "") throw new Error(`generateScenario: template #${i} has no id`);
    if (!Number.isFinite(template.weight) || template.weight <= 0) {
      throw new Error(`template ${template.id}: weight must be a positive number, got ${template.weight}`);
    }
    if (!Array.isArray(template.trueVolWaypoints)) throw new Error(`template ${template.id}: trueVolWaypoints must be an array`);
  });
}

export function generateScenario(seed, templates) {
  const seedNumber = parseSeed(seed);
  checkTemplates(templates);
  const rng = createRng(`scenario:${seedNumber}`);
  const template = rng.weightedChoice(templates, templates.map((t) => t.weight));
  const fail = (message) => {
    throw new Error(`template ${template.id}: ${message}`);
  };
  const { id, weight, ...body } = template;
  const drawn = resolveRanges(body, "", null, rng, fail);
  const waypointSteps = drawn.trueVolWaypoints.map((w, i) => {
    if (!Number.isInteger(w.step)) fail(`trueVolWaypoints[${i}].step must be a whole number or a step range, got ${JSON.stringify(w.step)}`);
    return w.step;
  });
  const resolved = resolveRefs(drawn, "", null, waypointSteps, fail);
  resolved.trueVolWaypoints = withWaypointDefaults(resolved.trueVolWaypoints);
  resolved.options = deriveStrikes(resolved.options ?? {}, resolved.underlying?.F0, fail);
  const scenario = { seed: seedNumber, templateId: id, engineVersion: ENGINE_VERSION, ...resolved };
  return validateScenario(scenario);
}
