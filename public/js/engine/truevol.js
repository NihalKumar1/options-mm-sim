const FIELDS = ["atm", "skew", "curv"];
const OFFSET_KEYS = { atm: "dAtm", skew: "dSkew", curv: "dCurv" };

function anchorsFor(scenario, rng) {
  const open = scenario.openVol;
  const start = {};
  for (const f of FIELDS) start[f] = open[f] + (2 * rng.uniform() - 1) * scenario.trueVolStartOffset[f];
  const middle = scenario.trueVolWaypoints.map((w) => {
    const curvePts = {};
    for (const f of FIELDS) curvePts[f] = open[f] + w[OFFSET_KEYS[f]];
    return { step: w.step, curvePts };
  });
  const held = middle.length > 0 ? middle[middle.length - 1].curvePts : start;
  return [{ step: 0, curvePts: start }, ...middle, { step: scenario.time.numSteps, curvePts: { ...held } }];
}

export function buildTrueVolPath(scenario, rng) {
  const numSteps = scenario.time.numSteps;
  const stepNoise = scenario.trueVolStepNoise;
  const anchors = anchorsFor(scenario, rng);
  const path = [];
  let seg = 0;
  for (let s = 0; s <= numSteps; s++) {
    while (anchors[seg + 1].step < s) seg++;
    const a = anchors[seg];
    const b = anchors[seg + 1];
    if (s === b.step) {
      path.push({ ...b.curvePts });
    } else {
      const w = (s - a.step) / (b.step - a.step);
      const point = {};
      for (const f of FIELDS) point[f] = a.curvePts[f] + w * (b.curvePts[f] - a.curvePts[f]);
      path.push(point);
    }
    if (s > 0 && s < numSteps) {
      for (const f of FIELDS) path[s][f] += rng.normal() * stepNoise[f];
    }
  }
  return path;
}
