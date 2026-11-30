import { formatFixed, formatDollars } from "./format.js";

export const ZERO_RISK = Object.freeze({
  deltaContracts: 0,
  gammaContractsPerPt: 0,
  dollarGammaPerPct: 0,
  vegaDollarsPerVolPt: 0,
  slopeDollarsPerSkewPt: 0,
  thetaDollarsPerDay: 0,
  pnlDollars: 0,
});

const ROWS = [
  { key: "deltaContracts", label: "Δ", title: "Delta in futures-equivalent contracts", format: (x) => formatFixed(x, 1) },
  { key: "gammaContractsPerPt", label: "Γ", title: "Gamma: delta change per 1 point of F", format: (x) => formatFixed(x, 3) },
  { key: "dollarGammaPerPct", label: "$Γ", title: "Dollar gamma: $ delta change per 1% move", format: formatDollars },
  { key: "vegaDollarsPerVolPt", label: "Vega", title: "$ per 1 vol point", format: formatDollars },
  { key: "slopeDollarsPerSkewPt", label: "Slope", title: "$ per 1 skew point", format: formatDollars },
  { key: "thetaDollarsPerDay", label: "Θ", title: "$ per trading day", format: formatDollars },
  { key: "pnlDollars", label: "P&L", title: "P&L marked at your own theo", format: formatDollars },
];

export function createRiskPanel(root) {
  root.replaceChildren();
  const title = document.createElement("h2");
  title.textContent = "Position";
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
  root.append(title, list);

  function update(risk, positions) {
    for (const row of ROWS) {
      const text = row.format(risk[row.key]);
      const cell = values[row.key];
      if (cell.textContent !== text) cell.textContent = text;
      cell.classList.toggle("neg", risk[row.key] < 0);
    }
    futuresDd.textContent = String(positions.futures);
  }

  return { update };
}
