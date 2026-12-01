import { volDecimalAt } from "../engine/volcurve.js";
import { NODES, nodeCurve, nodeStrikes } from "../engine/nodecurve.js";
import { formatFixed, formatDollars } from "./format.js";
import { drawSmile, drawLines } from "./charts.js";
import { createPostScore } from "./postscore.js";
import { leaderboardUrl } from "./seedpick.js";

const YOURS_COLOR = "--link";
const TRUE_COLOR = "--offer";
const PNL_COLOR = "--bid";

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(text, className, onClick) {
  const node = el("button", className, text);
  node.type = "button";
  if (onClick) node.addEventListener("click", onClick);
  return node;
}

function section(title) {
  const wrap = el("section", "gameover-section");
  wrap.append(el("h3", "", title));
  return wrap;
}

function definitionList(rows) {
  const list = el("dl", "gameover-list");
  for (const { label, value, className } of rows) {
    const dt = el("dt", className?.includes("final") ? "final" : "", label);
    const dd = el("dd", `mono ${className ?? ""}`.trim(), value);
    list.append(dt, dd);
  }
  return list;
}

function signedClass(x) {
  return x < 0 ? "neg" : "";
}

function breachLabel(name, steps, msPerStep) {
  const seconds = Math.round((steps * msPerStep) / 1000);
  return `${name} limit breached for ${steps} steps (${seconds} s)`;
}

function scoreRows(score, msPerStep) {
  return [
    { label: "P&L at your theo", value: formatDollars(score.pnlOwn), className: signedClass(score.pnlOwn) },
    { label: "P&L at the true surface", value: formatDollars(score.pnlTrue), className: signedClass(score.pnlTrue) },
    { label: breachLabel("Delta", score.deltaBreachSteps, msPerStep), value: formatDollars(-score.penaltyDelta), className: score.penaltyDelta > 0 ? "neg" : "" },
    { label: breachLabel("Vega", score.vegaBreachSteps, msPerStep), value: formatDollars(-score.penaltyVega), className: score.penaltyVega > 0 ? "neg" : "" },
    { label: "Final score", value: formatDollars(score.score), className: `final ${signedClass(score.score)}` },
  ];
}

function countRows(score) {
  return [
    { label: "Fills", value: String(score.fills) },
    { label: "Option volume", value: `${score.volume} contracts` },
    { label: "Futures volume", value: `${score.futuresVolume} contracts` },
    { label: "Edge captured", value: formatDollars(score.edgeCaptured), className: signedClass(score.edgeCaptured) },
  ];
}

function volTable({ openVol, playerNodeVolPts, trueEnd, F, tYears }) {
  const table = el("table", "gameover-vol mono");
  const head = el("tr");
  for (const text of ["", "Opening", "Yours", "True"]) head.append(el("th", "", text));
  table.append(head);
  nodeStrikes(playerNodeVolPts, F, tYears).forEach((K, i) => {
    const row = el("tr");
    row.append(el("th", "", NODES[i].label));
    const cells = [volDecimalAt(openVol, K, F) * 100, playerNodeVolPts[i], volDecimalAt(trueEnd, K, F) * 100];
    for (const pts of cells) row.append(el("td", "", formatFixed(pts, 2)));
    table.append(row);
  });
  return table;
}

function chartBlock(title) {
  const wrap = el("div", "gameover-chart");
  const canvas = el("canvas");
  wrap.append(el("h3", "", title), canvas);
  return { wrap, canvas };
}

function smilePts(curvePts, strikes, F) {
  return strikes.map((K) => volDecimalAt(curvePts, K, F) * 100);
}

function nodeSmilePts(nodeVolPts, tYears, strikes, F) {
  const volAt = nodeCurve(nodeVolPts, tYears);
  return strikes.map((K) => volAt(K, F) * 100);
}

export function createGameOver(root, { seed, engineVersion, msPerStep, onPlayAgain, onNewSeed }) {
  root.replaceChildren();
  root.hidden = true;
  let data = null;

  const card = el("div", "gameover-card");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-modal", "true");
  card.setAttribute("aria-labelledby", "gameover-title");
  const close = button("×", "gameover-close", () => hide());
  close.title = "Close (Esc). Reopen with Results in the top bar.";
  close.setAttribute("aria-label", "Close");
  const heading = el("h2", "", `Game over · Seed ${seed}`);
  heading.id = "gameover-title";
  const scenarioLine = el("p", "gameover-scenario");
  const summary = el("div", "gameover-summary");
  const smile = chartBlock("Vol smile at the final step: yours vs true");
  const atmPath = chartBlock("ATM vol over the game: yours vs true");
  const pnlChart = chartBlock("P&L at your theo");
  const charts = el("div", "gameover-charts");
  charts.append(smile.wrap, atmPath.wrap, pnlChart.wrap);

  const post = createPostScore({ seed, engineVersion });

  const actions = el("div", "gameover-actions");
  actions.append(
    button("Play again (same seed)", "primary", () => onPlayAgain()),
    button("New random seed", "", () => onNewSeed()),
    button("View leaderboard", "", () => {
      window.location.href = leaderboardUrl(seed);
    }),
  );

  const manualLink = el("a", "", "How scoring works");
  Object.assign(manualLink, { href: "/manual#scoring", target: "_blank", rel: "noopener" });
  const manualNote = el("p", "muted gameover-manual");
  manualNote.append(manualLink);

  card.append(close, heading, scenarioLine, summary, manualNote, charts, post.element, actions);
  root.append(card);

  function renderSummary({ scenario, score, playerNodeVolPts, tYears, trueEnd, F }) {
    scenarioLine.replaceChildren(el("strong", "", scenario.title), ` · ${scenario.description}`);
    const scoreSection = section("Score");
    scoreSection.append(definitionList(scoreRows(score, msPerStep)));
    const volSection = section("Your vol vs true vol");
    volSection.append(volTable({ openVol: scenario.openVol, playerNodeVolPts, trueEnd, F, tYears }));
    const countSection = section("Trading");
    countSection.append(definitionList(countRows(score)));
    summary.replaceChildren(scoreSection, volSection, countSection);
  }

  function drawCharts() {
    if (!data) return;
    const { strikes, F, playerNodeVolPts, tYears, trueEnd, trueAtmPath, history, numSteps } = data;
    drawSmile(smile.canvas, {
      strikes,
      F,
      curves: [
        { volPts: nodeSmilePts(playerNodeVolPts, tYears, strikes, F), color: YOURS_COLOR, label: "Yours" },
        { volPts: smilePts(trueEnd, strikes, F), color: TRUE_COLOR, label: "True" },
      ],
    });
    drawLines(atmPath.canvas, {
      numSteps,
      series: [
        { values: history.atmPts, color: YOURS_COLOR, label: "Your ATM" },
        { values: trueAtmPath, color: TRUE_COLOR, label: "True ATM" },
      ],
    });
    drawLines(pnlChart.canvas, {
      numSteps,
      minPad: 100,
      formatY: formatDollars,
      series: [{ values: history.pnlDollars, color: PNL_COLOR, label: "P&L (own theo)" }],
    });
  }

  function show(next) {
    data = next;
    renderSummary(next);
    post.setScore(next.score);
    root.hidden = false;
    drawCharts();
    close.focus();
  }

  function reopen() {
    if (!data) return;
    root.hidden = false;
    drawCharts();
    close.focus();
  }

  function hide() {
    root.hidden = true;
  }

  function clear() {
    data = null;
    hide();
  }

  function isOpen() {
    return !root.hidden;
  }

  root.addEventListener("click", (event) => {
    if (event.target === root) hide();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && isOpen()) hide();
  });
  window.addEventListener("resize", () => {
    if (isOpen()) drawCharts();
  });

  return { show, reopen, hide, clear, isOpen };
}
