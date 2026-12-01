import { formatFixed, formatSigned, formatDollars, formatSignedDollars } from "./format.js";
import { penaltyDollars } from "../engine/scoring.js";

const AMBER_FRACTION = 0.8;
const LIMITS = [
  { greek: "deltaContracts", limit: "deltaLimit", steps: "deltaBreachSteps", penalty: "penaltyDelta", label: "Δ", title: "Delta in contracts vs the ± delta limit", format: (x) => formatFixed(x, 1), formatSigned: (x) => formatSigned(x, 1) },
  { greek: "vegaDollarsPerVolPt", limit: "vegaLimit", steps: "vegaBreachSteps", penalty: "penaltyVega", label: "Vega", title: "Vega in $ per vol point vs the ± vega limit", format: formatDollars, formatSigned: formatSignedDollars },
];

const ROWS = [
  { key: "deltaContracts", label: "Δ", title: "Delta in futures-equivalent contracts", format: (x) => formatFixed(x, 1) },
  { key: "gammaContractsPerPt", label: "Γ", title: "Gamma: delta change per 1 point of F", format: (x) => formatFixed(x, 3) },
  { key: "dollarGammaPerPct", label: "$Γ", title: "Dollar gamma: $ delta change per 1% move", format: formatDollars },
  { key: "vegaDollarsPerVolPt", label: "Vega", title: "$ per 1 vol point", format: formatDollars },
  { key: "thetaDollarsPerDay", label: "Θ", title: "$ per trading day", format: formatDollars },
  { key: "pnlDollars", label: "P&L", title: "P&L marked at your own theo", format: formatDollars },
];

export function createRiskPanel(root) {
  root.replaceChildren();
  const list = document.createElement("dl");
  list.className = "risk-list";
  const values = {};
  for (const row of ROWS) {
    const dt = document.createElement("dt");
    dt.textContent = row.label;
    dt.title = row.title;
    const dd = document.createElement("dd");
    dd.className = "mono";
    list.append(dt, dd);
    values[row.key] = dd;
  }
  const futuresDt = document.createElement("dt");
  futuresDt.textContent = "Futures";
  futuresDt.title = "Futures position in contracts";
  const futuresDd = document.createElement("dd");
  futuresDd.className = "mono";
  list.append(futuresDt, futuresDd);
  const limitsWrap = document.createElement("div");
  limitsWrap.className = "limits";
  const bars = LIMITS.map((spec) => createLimitBar(limitsWrap, spec));
  root.append(list, limitsWrap);

  function update(risk, positions, { breaches, limits }) {
    for (const row of ROWS) {
      const text = row.format(risk[row.key]);
      const cell = values[row.key];
      if (cell.textContent !== text) cell.textContent = text;
      cell.classList.toggle("neg", risk[row.key] < 0);
    }
    futuresDd.textContent = String(positions.futures);
    const penalties = penaltyDollars(breaches, limits);
    for (const bar of bars) bar.update(risk, breaches, limits, penalties);
  }

  return { update };
}

function div(className, text) {
  const node = document.createElement("div");
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function createLimitBar(parent, spec) {
  const head = div("limit-head");
  const name = document.createElement("span");
  name.textContent = spec.label;
  head.title = spec.title;
  const value = document.createElement("span");
  value.className = "mono";
  head.append(name, value);
  const track = div("limit-track");
  const fill = div("limit-fill");
  track.append(fill);
  const note = div("limit-note mono");
  const wrap = div("limit");
  wrap.append(head, track, note);
  parent.append(wrap);

  function update(risk, breaches, limits, penalties) {
    const signedValue = risk[spec.greek];
    const magnitude = Math.abs(signedValue);
    const limit = limits[spec.limit];
    const fraction = magnitude / limit;
    value.textContent = `${spec.formatSigned(signedValue)} / ±${spec.format(limit)}`;
    fill.style.width = `${Math.min(fraction, 1) * 100}%`;
    wrap.classList.toggle("breached", magnitude > limit);
    wrap.classList.toggle("warn", magnitude <= limit && fraction >= AMBER_FRACTION);
    note.textContent = `breached: ${breaches[spec.steps]} steps · ${formatDollars(-penalties[spec.penalty])}`;
  }

  return { update };
}
