import { drawLines } from "./charts.js";
import { formatFixed, formatSigned } from "./format.js";

const FIELDS = [
  { key: "atm", label: "ATM", digits: 2 },
  { key: "skew", label: "Skew", digits: 2 },
  { key: "curv", label: "Curv", digits: 3 },
];

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function isDebugRequested(search) {
  return new URLSearchParams(search).get("debug") === "1";
}

export function createDebugOverlay(root, { tape, numSteps }) {
  root.replaceChildren();
  root.hidden = false;
  root.setAttribute("aria-label", "Debug: true vol vs yours");
  const title = el("h2", "", "Debug · true vol vs yours");
  const table = el("table", "debug-table mono");
  const head = el("tr");
  for (const text of ["", "True", "Yours", "Yours − true"]) head.append(el("th", "", text));
  table.append(head);
  const cells = {};
  for (const field of FIELDS) {
    const tr = el("tr");
    const trueCell = el("td");
    const yoursCell = el("td");
    const diffCell = el("td");
    tr.append(el("th", "", field.label), trueCell, yoursCell, diffCell);
    table.append(tr);
    cells[field.key] = { trueCell, yoursCell, diffCell };
  }
  const canvas = el("canvas", "debug-chart");
  root.append(title, table, canvas);

  function update({ step, playerVol, playerAtmPath }) {
    const truth = tape.trueVol[step];
    for (const field of FIELDS) {
      const { trueCell, yoursCell, diffCell } = cells[field.key];
      const diff = playerVol[field.key] - truth[field.key];
      trueCell.textContent = formatFixed(truth[field.key], field.digits);
      yoursCell.textContent = formatFixed(playerVol[field.key], field.digits);
      diffCell.textContent = formatSigned(diff, field.digits);
    }
    drawLines(canvas, {
      numSteps,
      series: [
        { label: "True ATM", values: tape.trueVol.slice(0, step + 1).map((v) => v.atm), color: "--amber" },
        { label: "Your ATM", values: playerAtmPath, color: "--link" },
      ],
      formatY: (v) => v.toFixed(1),
    });
  }

  return { update };
}
