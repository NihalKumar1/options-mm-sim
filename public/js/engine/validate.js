import { buildStrikes } from "./strikes.js";

export const SPREAD_TYPES = ["vertical", "butterfly", "riskReversal", "straddle", "strangle"];
const VOL_FIELDS = ["atm", "skew", "curv"];
const MAX_RATE_PER_STEP = 50;

function checker(prefix) {
  const fail = (message) => {
    throw new Error(`${prefix}: ${message}`);
  };

  function number(path, value, { gt, gte, lt, lte, integer } = {}) {
    if (typeof value !== "number" || !Number.isFinite(value)) fail(`${path} must be a finite number, got ${JSON.stringify(value)}`);
    if (integer && !Number.isInteger(value)) fail(`${path} must be a whole number, got ${value}`);
    if (gt !== undefined && !(value > gt)) fail(`${path} must be > ${gt}, got ${value}`);
    if (gte !== undefined && !(value >= gte)) fail(`${path} must be >= ${gte}, got ${value}`);
    if (lt !== undefined && !(value < lt)) fail(`${path} must be < ${lt}, got ${value}`);
    if (lte !== undefined && !(value <= lte)) fail(`${path} must be <= ${lte}, got ${value}`);
    return value;
  }

  function object(path, value) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) fail(`${path} must be an object`);
    return value;
  }

  function array(path, value, { nonEmpty } = {}) {
    if (!Array.isArray(value)) fail(`${path} must be an array`);
    if (nonEmpty && value.length === 0) fail(`${path} must not be empty`);
    return value;
  }

  function pair(path, value, opts) {
    array(path, value);
    if (value.length !== 2) fail(`${path} must be [low, high]`);
    number(`${path}[0]`, value[0], opts);
    number(`${path}[1]`, value[1], opts);
    if (value[0] > value[1]) fail(`${path}: low ${value[0]} is above high ${value[1]}`);
    return value;
  }

  function schedule(path, regimes, valueKey, valueOpts, numSteps) {
    array(path, regimes, { nonEmpty: true });
    regimes.forEach((regime, i) => {
      object(`${path}[${i}]`, regime);
      number(`${path}[${i}].fromStep`, regime.fromStep, { integer: true, gte: 0, lte: numSteps });
      if (i === 0 && regime.fromStep !== 0) fail(`${path}[0].fromStep must be 0`);
      if (i > 0 && regime.fromStep <= regimes[i - 1].fromStep) fail(`${path}: fromStep values must increase`);
      number(`${path}[${i}].${valueKey}`, regime[valueKey], valueOpts);
    });
  }

  return { fail, number, object, array, pair, schedule };
}

function checkVolTriple(c, path, value, opts) {
  c.object(path, value);
  for (const field of VOL_FIELDS) c.number(`${path}.${field}`, value[field], opts?.[field] ?? opts?.all);
}

function checkTime(c, s) {
  const time = c.object("time", s.time);
  c.number("time.numSteps", time.numSteps, { integer: true, gte: 2 });
  c.number("time.daysAtStart", time.daysAtStart, { gt: 0 });
  c.number("time.daysPerStep", time.daysPerStep, { gt: 0 });
  c.number("time.rate", time.rate);
  if (time.daysAtStart - time.numSteps * time.daysPerStep <= 0) c.fail("the option must not expire before the last step");
  return time.numSteps;
}

function checkMarket(c, s) {
  const u = c.object("underlying", s.underlying);
  if (typeof u.symbol !== "string" || u.symbol === "") c.fail("underlying.symbol must be a non-empty string");
  c.number("underlying.F0", u.F0, { gt: 0 });
  c.number("underlying.futuresTick", u.futuresTick, { gt: 0 });
  c.number("underlying.futuresHalfSpread", u.futuresHalfSpread, { gte: 0 });
  const o = c.object("options", s.options);
  c.number("options.strikeMin", o.strikeMin, { gt: 0 });
  c.number("options.strikeMax", o.strikeMax, { gt: 0 });
  c.number("options.strikeStep", o.strikeStep, { gt: 0 });
  c.number("options.numStrikes", o.numStrikes, { integer: true, gte: 1 });
  c.number("options.optionTick", o.optionTick, { gt: 0 });
  c.number("options.multiplier", o.multiplier, { gt: 0 });
  let strikes;
  try {
    strikes = buildStrikes(s);
  } catch (error) {
    c.fail(error.message);
  }
  if (strikes.length !== o.numStrikes) c.fail(`options.numStrikes is ${o.numStrikes} but the strike range has ${strikes.length}`);
}

function checkVol(c, s, numSteps) {
  checkVolTriple(c, "openVol", s.openVol, { atm: { gt: 0 } });
  checkVolTriple(c, "volTicks", s.volTicks, { all: { gt: 0 } });
  checkVolTriple(c, "trueVolStartOffset", s.trueVolStartOffset, { all: { gte: 0 } });
  checkVolTriple(c, "trueVolEndNoise", s.trueVolEndNoise, { all: { gte: 0 } });
  checkVolTriple(c, "trueVolStepNoise", s.trueVolStepNoise, { all: { gte: 0 } });
  const waypoints = c.array("trueVolWaypoints", s.trueVolWaypoints);
  waypoints.forEach((w, i) => {
    const path = `trueVolWaypoints[${i}]`;
    c.object(path, w);
    c.number(`${path}.step`, w.step, { integer: true, gte: 1, lte: numSteps - 1 });
    if (i > 0 && w.step <= waypoints[i - 1].step) c.fail("trueVolWaypoints steps must increase");
    for (const key of ["dAtm", "dSkew", "dCurv"]) c.number(`${path}.${key}`, w[key]);
  });
}

function checkPath(c, s, numSteps) {
  c.schedule("realizedVol", s.realizedVol, "volDecimal", { gt: 0 }, numSteps);
  c.number("driftPerYear", s.driftPerYear);
  c.array("jumps", s.jumps).forEach((jump, i) => {
    c.object(`jumps[${i}]`, jump);
    c.number(`jumps[${i}].step`, jump.step, { integer: true, gte: 1, lte: numSteps });
    c.number(`jumps[${i}].pct`, jump.pct, { gt: -1 });
  });
}

function checkFlow(c, s, numSteps) {
  const flow = c.object("flow", s.flow);
  c.schedule("flow.ordersPerStep", flow.ordersPerStep, "rate", { gte: 0, lte: MAX_RATE_PER_STEP }, numSteps);
  c.number("flow.informedShare", flow.informedShare, { gte: 0, lte: 1 });
  c.number("flow.informedAggression", flow.informedAggression, { gte: 0 });
  c.number("flow.noiseAggression", flow.noiseAggression, { gte: 0 });
  c.object("flow.sizeDist", flow.sizeDist);
  c.number("flow.sizeDist.min", flow.sizeDist.min, { integer: true, gte: 1 });
  c.number("flow.sizeDist.max", flow.sizeDist.max, { integer: true, gte: flow.sizeDist.min });
  c.number("flow.spreadShare", flow.spreadShare, { gte: 0, lte: 1 });
  c.array("flow.spreadTypes", flow.spreadTypes, { nonEmpty: flow.spreadShare > 0 }).forEach((type) => {
    if (!SPREAD_TYPES.includes(type)) c.fail(`flow.spreadTypes: unknown spread type "${type}"`);
  });
  const weighting = c.object("flow.strikeWeighting", flow.strikeWeighting);
  if (weighting.type !== "gaussianDelta") c.fail(`flow.strikeWeighting.type must be "gaussianDelta", got ${weighting.type}`);
  c.number("flow.strikeWeighting.width", weighting.width, { gt: 0 });
  c.number("flow.otmShare", flow.otmShare, { gte: 0, lte: 1 });
}

function checkParticipants(c, s, numSteps) {
  const comp = c.object("competitor", s.competitor);
  c.number("competitor.baseEdge", comp.baseEdge, { gt: 0 });
  c.number("competitor.aggressiveEdge", comp.aggressiveEdge, { gt: 0 });
  c.number("competitor.size", comp.size, { integer: true, gte: 1 });
  c.number("competitor.aggressiveEpisodes", comp.aggressiveEpisodes, { integer: true, gte: 0 });
  c.pair("competitor.episodeSteps", comp.episodeSteps, { integer: true, gte: 1, lte: numSteps });
  c.number("competitor.episodeStrikes", comp.episodeStrikes, { integer: true, gte: 1 });
  c.pair("competitor.quoteDeltaBand", comp.quoteDeltaBand, { gte: 0, lte: 1 });
  const combos = c.object("restingCombos", s.restingCombos);
  c.number("restingCombos.perStep", combos.perStep, { gte: 0, lte: MAX_RATE_PER_STEP });
  c.pair("restingCombos.ttlSteps", combos.ttlSteps, { integer: true, gte: 1 });
  c.pair("restingCombos.halfWidth", combos.halfWidth, { gte: 0 });
  if (combos.perStep > 0 && s.flow.spreadTypes.length === 0) c.fail("restingCombos needs at least one flow.spreadTypes entry");
}

function checkPlayer(c, s) {
  const start = c.object("playerStart", s.playerStart);
  c.number("playerStart.edge", start.edge, { gt: 0 });
  c.number("playerStart.quoteSize", start.quoteSize, { integer: true, gte: 0 });
  const risk = c.object("risk", s.risk);
  c.number("risk.deltaLimit", risk.deltaLimit, { gt: 0 });
  c.number("risk.vegaLimit", risk.vegaLimit, { gt: 0 });
  c.number("risk.deltaPenaltyPerStep", risk.deltaPenaltyPerStep, { gte: 0 });
  c.number("risk.vegaPenaltyPerStep", risk.vegaPenaltyPerStep, { gte: 0 });
}

export function validateScenario(s) {
  if (s === null || typeof s !== "object") throw new Error("validateScenario: scenario must be an object");
  const c = checker(`scenario ${s.templateId ?? "?"}`);
  if (s.seed !== null && !(Number.isInteger(s.seed) && s.seed >= 1 && s.seed <= 100)) c.fail(`seed must be null or 1-100, got ${s.seed}`);
  if (typeof s.templateId !== "string" || s.templateId === "") c.fail("templateId must be a non-empty string");
  c.number("engineVersion", s.engineVersion, { integer: true, gte: 1 });
  if (typeof s.title !== "string") c.fail("title must be a string");
  if (typeof s.description !== "string") c.fail("description must be a string");
  const numSteps = checkTime(c, s);
  checkMarket(c, s);
  checkVol(c, s, numSteps);
  checkPath(c, s, numSteps);
  checkFlow(c, s, numSteps);
  checkParticipants(c, s, numSteps);
  checkPlayer(c, s);
  return s;
}
