import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { BOT_KINDS, prepareSeed, playGame } from "./bots.mjs";

const SCENARIOS_DIR = new URL("../public/scenarios/", import.meta.url);
const ALL_SEEDS = Array.from({ length: 100 }, (_, i) => i + 1);

export const BAR = {
  minSeedWinsVsDoNothing: 80,
  minSeedWinsVsWrongVol: 95,
  maxAbsScoreDollars: 250000,
  penaltyShareLo: 0.02,
  penaltyShareHi: 0.3,
  doNothingDeltaPenaltyShareMin: 0.2,
};

function readJson(relative) {
  return JSON.parse(readFileSync(new URL(relative, SCENARIOS_DIR), "utf8"));
}

export function loadTemplates() {
  return readJson("index.json").map((id) => readJson(`templates/${id}.json`));
}

function quantile(sorted, q) {
  if (sorted.length === 0) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function summary(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return { min: sorted[0], p25: quantile(sorted, 0.25), median: quantile(sorted, 0.5), p75: quantile(sorted, 0.75), max: sorted[sorted.length - 1] };
}

const median = (values) => summary(values).median;

export function runAll(seeds = ALL_SEEDS, templates = loadTemplates()) {
  const games = [];
  for (const seed of seeds) {
    const prepared = prepareSeed(seed, templates);
    for (const kind of BOT_KINDS) games.push(playGame(prepared, kind));
  }
  return { templateIds: templates.map((t) => t.id), games };
}

function bySeed(games) {
  const map = new Map();
  for (const game of games) {
    if (!map.has(game.seed)) map.set(game.seed, {});
    map.get(game.seed)[game.bot] = game;
  }
  return [...map.values()];
}

export function evaluate({ templateIds, games }) {
  const seeds = bySeed(games);
  const counts = Object.fromEntries(templateIds.map((id) => [id, seeds.filter((s) => s.sensible.templateId === id).length]));
  const winsVsDoNothing = seeds.filter((s) => s.sensible.score > s.doNothing.score).length;
  const winsVsWrongVol = seeds.filter((s) => s.sensible.score > s.wrongVol.score).length;
  const perTemplate = {};
  for (const id of templateIds) {
    const rows = seeds.filter((s) => s.sensible.templateId === id);
    if (rows.length === 0) continue;
    perTemplate[id] = {};
    for (const kind of BOT_KINDS) {
      const list = rows.map((s) => s[kind]);
      perTemplate[id][kind] = {
        score: summary(list.map((g) => g.score)),
        pnlTrue: summary(list.map((g) => g.pnlTrue)),
        penalty: summary(list.map((g) => g.penalty)),
        deltaBreachSteps: summary(list.map((g) => g.deltaBreachSteps)),
        vegaBreachSteps: summary(list.map((g) => g.vegaBreachSteps)),
        customerFills: summary(list.map((g) => g.customerFills)),
      };
    }
  }
  const degenerate = games
    .filter((g) => g.bot === "sensible" && (g.customerFills === 0 || Math.abs(g.score) > BAR.maxAbsScoreDollars))
    .map((g) => ({ seed: g.seed, templateId: g.templateId, customerFills: g.customerFills, score: g.score }));
  const extremes = Object.fromEntries(BOT_KINDS.map((kind) => {
    const list = games.filter((g) => g.bot === kind);
    const worst = list.reduce((a, b) => (b.score < a.score ? b : a));
    const best = list.reduce((a, b) => (b.score > a.score ? b : a));
    return [kind, { worst: { seed: worst.seed, score: worst.score }, best: { seed: best.seed, score: best.score } }];
  }));
  const sensible = seeds.map((s) => s.sensible);
  const doNothing = seeds.map((s) => s.doNothing);
  const sensibleAbsPnl = median(sensible.map((g) => Math.abs(g.pnlTrue)));
  const penaltyShare = median(sensible.map((g) => g.penalty)) / sensibleAbsPnl;
  const doNothingDeltaPenaltyShare = median(doNothing.map((g) => g.penaltyDelta)) / sensibleAbsPnl;
  const templateMediansOk = Object.entries(perTemplate).map(([id, t]) => ({
    id,
    ok: t.sensible.score.median > t.doNothing.score.median && t.sensible.score.median > t.wrongVol.score.median,
  }));
  const checks = [
    { name: `sensible beats do-nothing on >= ${BAR.minSeedWinsVsDoNothing} seeds`, value: winsVsDoNothing, ok: winsVsDoNothing >= BAR.minSeedWinsVsDoNothing },
    { name: `sensible beats wrong-vol on >= ${BAR.minSeedWinsVsWrongVol} seeds`, value: winsVsWrongVol, ok: winsVsWrongVol >= BAR.minSeedWinsVsWrongVol },
    { name: "sensible has the best median score in every template", value: templateMediansOk.filter((t) => !t.ok).map((t) => t.id).join(",") || "all", ok: templateMediansOk.every((t) => t.ok) },
    { name: `no degenerate seeds (sensible: 0 fills or |score| > ${BAR.maxAbsScoreDollars})`, value: degenerate.length, ok: degenerate.length === 0 },
    { name: `sensible median penalty / median |pnlTrue| in [${BAR.penaltyShareLo}, ${BAR.penaltyShareHi}]`, value: penaltyShare, ok: penaltyShare >= BAR.penaltyShareLo && penaltyShare <= BAR.penaltyShareHi },
    { name: `do-nothing median delta penalty / sensible median |pnlTrue| >= ${BAR.doNothingDeltaPenaltyShareMin}`, value: doNothingDeltaPenaltyShare, ok: doNothingDeltaPenaltyShare >= BAR.doNothingDeltaPenaltyShareMin },
  ];
  return { counts, winsVsDoNothing, winsVsWrongVol, perTemplate, degenerate, extremes, checks, pass: checks.every((c) => c.ok) };
}

function dollars(x) {
  const k = x / 1000;
  return `${k >= 0 ? " " : "-"}${Math.abs(k).toFixed(1)}k`.padStart(8);
}

function row(label, s, format) {
  return `  ${label.padEnd(18)}${["min", "p25", "median", "p75", "max"].map((k) => format(s[k])).join("")}`;
}

function printReport(report) {
  const lines = ["Template counts (seeds 1-100):"];
  for (const [id, n] of Object.entries(report.counts)) lines.push(`  ${id.padEnd(10)} ${n}`);
  for (const [id, bots] of Object.entries(report.perTemplate)) {
    lines.push("", `${id} (${report.counts[id]} seeds)          min     p25  median     p75     max`);
    for (const kind of BOT_KINDS) {
      lines.push(row(`${kind} score`, bots[kind].score, dollars));
      lines.push(row(`${kind} pnlTrue`, bots[kind].pnlTrue, dollars));
      lines.push(row(`${kind} penalty`, bots[kind].penalty, dollars));
      lines.push(row(`${kind} Δ/vega st`, bots[kind].deltaBreachSteps, (x) => x.toFixed(0).padStart(8)) + "  |" + ["min", "p25", "median", "p75", "max"].map((k) => bots[kind].vegaBreachSteps[k].toFixed(0).padStart(5)).join(""));
      lines.push(row(`${kind} fills`, bots[kind].customerFills, (x) => x.toFixed(0).padStart(8)));
    }
  }
  if (report.degenerate.length > 0) {
    lines.push("", "Degenerate seeds:");
    for (const d of report.degenerate) lines.push(`  seed ${d.seed} ${d.templateId}: fills ${d.customerFills}, score ${dollars(d.score)}`);
  }
  lines.push("", "Extremes (all seeds):");
  for (const [kind, e] of Object.entries(report.extremes)) {
    lines.push(`  ${kind.padEnd(10)} worst ${dollars(e.worst.score)} (seed ${e.worst.seed})  best ${dollars(e.best.score)} (seed ${e.best.seed})`);
  }
  lines.push("", "Checks:");
  for (const c of report.checks) {
    const value = typeof c.value === "number" && !Number.isInteger(c.value) ? c.value.toFixed(3) : c.value;
    lines.push(`  ${c.ok ? "PASS" : "FAIL"}  ${c.name}: ${value}`);
  }
  lines.push("", report.pass ? "PASS" : "FAIL");
  console.log(lines.join("\n"));
}

function printSeed(seed) {
  const prepared = prepareSeed(seed, loadTemplates());
  console.log(`seed ${seed}: ${prepared.scenario.templateId}`);
  for (const kind of BOT_KINDS) {
    const g = playGame(prepared, kind);
    console.log(`  ${kind.padEnd(10)} score ${dollars(g.score)}  pnlTrue ${dollars(g.pnlTrue)}  pnlOwn ${dollars(g.pnlOwn)}  penalty ${dollars(g.penalty)} (delta ${g.deltaBreachSteps}, vega ${g.vegaBreachSteps} steps)  fills ${g.customerFills}  hedges ${g.hedges}`);
  }
}

function main(argv) {
  const seedIndex = argv.indexOf("--seed");
  if (seedIndex >= 0) {
    printSeed(Number(argv[seedIndex + 1]));
    return;
  }
  const report = evaluate(runAll());
  if (argv.includes("--json")) console.log(JSON.stringify(report, null, 2));
  else printReport(report);
  process.exitCode = report.pass ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
