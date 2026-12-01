import { NODES } from "../engine/nodecurve.js";
import { volDecimalAt } from "../engine/volcurve.js";
import { drawLines } from "./charts.js";
import { formatFixed, formatSigned } from "./format.js";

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
  const cells = NODES.map((node) => {
    const tr = el("tr");
    const trueCell = el("td");
    const yoursCell = el("td");
    const diffCell = el("td");
    tr.append(el("th", "", node.label), trueCell, yoursCell, diffCell);
    table.append(tr);
    return { trueCell, yoursCell, diffCell };
  });
  const canvas = el("canvas", "debug-chart");
  root.append(title, table, canvas);

  function update({ step, nodeVolPts, nodeKs, F, playerAtmPath }) {
    const truth = tape.trueVol[step];
    cells.forEach(({ trueCell, yoursCell, diffCell }, i) => {
      const truePts = volDecimalAt(truth, nodeKs[i], F) * 100;
      trueCell.textContent = formatFixed(truePts, 2);
      yoursCell.textContent = formatFixed(nodeVolPts[i], 2);
      diffCell.textContent = formatSigned(nodeVolPts[i] - truePts, 2);
    });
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
