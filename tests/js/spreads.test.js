import { test } from "node:test";
import assert from "node:assert/strict";
import {
  vertical, butterfly, riskReversal, straddle, strangle, single, custom,
  spreadLabel, spreadTheo, spreadGreeks, comboAlert, toggleCell, structureFromCells,
} from "../../public/js/engine/spreads.js";
import { initPlayerState, quoteBoard } from "../../public/js/engine/state.js";
import { buildStrikes } from "../../public/js/engine/strikes.js";
import { tYearsFromDays, black76 } from "../../public/js/engine/pricing.js";
import { generateScenario } from "../../public/js/engine/scenario.js";
import { buildTape } from "../../public/js/engine/tape.js";
import { loadFixture, loadTemplates, ALL_SEEDS } from "./helpers.js";

const fixture = loadFixture();
const strikes = buildStrikes(fixture);
const F = fixture.underlying.F0;
const tYears = tYearsFromDays(fixture.time.daysAtStart);
const r = fixture.time.rate;
const tick = fixture.options.optionTick;
const player = initPlayerState(fixture, tYears);
const rows = quoteBoard(player, F, tYears, r, strikes, tick);
const rowAt = (K) => rows.find((row) => row.strike === K);
const close = (a, b, tol = 1e-12) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`);
const leg = (strike, type, ratio) => ({ strike, type, ratio });
const cell = (strike, type) => ({ strike, type });

test("constructors build the tape's leg order, ratios and labels", () => {
  assert.deepEqual(vertical("call", 370, 380), { legs: [leg(370, "call", 1), leg(380, "call", -1)], label: "C 370/380 vert" });
  assert.deepEqual(vertical("put", 370, 360), { legs: [leg(370, "put", 1), leg(360, "put", -1)], label: "P 360/370 vert" });
  assert.deepEqual(butterfly("call", 370, 380, 390), { legs: [leg(370, "call", 1), leg(380, "call", -2), leg(390, "call", 1)], label: "C 370/380/390 fly" });
  assert.deepEqual(riskReversal(360, 380), { legs: [leg(380, "call", 1), leg(360, "put", -1)], label: "RR 360P/380C" });
  assert.deepEqual(straddle(370), { legs: [leg(370, "call", 1), leg(370, "put", 1)], label: "370 straddle" });
  assert.deepEqual(strangle(360, 380), { legs: [leg(360, "put", 1), leg(380, "call", 1)], label: "360/380 strangle" });
  assert.deepEqual(single("put", 362.5), { legs: [leg(362.5, "put", 1)], label: "P 362.5" });
});

test("non-canonical structures get a generic signed label", () => {
  assert.equal(vertical("call", 380, 370).label, "+1 C380 −1 C370");
  assert.equal(butterfly("call", 370, 380, 400).label, "+1 C370 −2 C380 +1 C400");
  assert.equal(custom([leg(370, "call", 2), leg(380, "put", -3)]).label, "+2 C370 −3 P380");
  assert.equal(spreadLabel({ legs: [leg(390, "call", 1), leg(370, "call", 1), leg(380, "call", -2)] }), "C 370/380/390 fly");
});

test("custom rejects malformed legs", () => {
  assert.throws(() => custom([]), /non-empty/);
  assert.throws(() => custom([leg(370, "swap", 1)]), /call or put/);
  assert.throws(() => custom([leg(370, "call", 0)]), /ratio/);
  assert.throws(() => custom([leg(370, "call", 1.5)]), /ratio/);
  assert.throws(() => custom([leg(370, "call", 1), leg(370, "call", -1)]), /two legs/);
  assert.throws(() => custom([leg(Number.NaN, "call", 1)]), /strike/);
});

test("spreadTheo is the ratio-weighted sum of leg theos", () => {
  const fly = butterfly("call", 360, 370, 380);
  close(spreadTheo(fly, rows), rowAt(360).call.theo - 2 * rowAt(370).call.theo + rowAt(380).call.theo);
  const rr = riskReversal(350, 390);
  close(spreadTheo(rr, rows), rowAt(390).call.theo - rowAt(350).put.theo);
  assert.throws(() => spreadTheo(single("call", 371), rows), /no board row/);
});

test("spreadGreeks is the ratio-weighted sum of every leg Greek", () => {
  const spread = custom([leg(350, "put", 2), leg(370, "call", -3), leg(400, "call", 1)]);
  const greeks = spreadGreeks(spread, rows);
  for (const key of ["delta", "gamma", "vegaPerVolPt", "thetaPerDay"]) {
    close(greeks[key], 2 * rowAt(350).put[key] - 3 * rowAt(370).call[key] + rowAt(400).call[key]);
  }
});

test("unit: spread vegaPerVolPt is the theo change per 1 vol point on every leg", () => {
  const spread = strangle(350, 390);
  const legTheo = (l, pts) => black76(l.type, F, l.strike, tYears, r, (rowAt(l.strike)[l.type].volPts + pts) / 100).price;
  const theoAt = (pts) => spread.legs.reduce((sum, l) => sum + l.ratio * legTheo(l, pts), 0);
  const centralPerVolPt = (theoAt(0.01) - theoAt(-0.01)) / 0.02;
  const vega = spreadGreeks(spread, rows).vegaPerVolPt;
  assert.ok(Math.abs(centralPerVolPt / vega - 1) < 1e-4, `${centralPerVolPt} vs ${vega}`);
});

test("spreadLabel reproduces every tape order and resting combo label across all seeds", () => {
  const templates = loadTemplates();
  let spreads = 0;
  for (const seed of ALL_SEEDS) {
    const tape = buildTape(generateScenario(seed, templates), seed);
    for (const order of [...tape.orders.values()].flat()) {
      assert.equal(spreadLabel(order), order.label);
      if (order.kind === "spread") spreads++;
    }
    for (const combo of [...tape.restingCombos.values()].flat()) assert.equal(spreadLabel(combo.spread), combo.spread.label);
  }
  assert.ok(spreads > 0);
});

test("comboAlert: red when bid ≥ theo, blue when ask ≤ theo, equality lights up", () => {
  assert.deepEqual(comboAlert({ bid: 1.2, ask: 1.5 }, 1.2), { red: true, blue: false });
  assert.deepEqual(comboAlert({ bid: 1.0, ask: 1.5 }, 1.5), { red: false, blue: true });
  assert.deepEqual(comboAlert({ bid: 1.0, ask: 1.5 }, 1.25), { red: false, blue: false });
  assert.deepEqual(comboAlert({ bid: 1.3, ask: 1.5 }, 1.25), { red: true, blue: false });
  assert.deepEqual(comboAlert({ bid: 1.0, ask: 1.2 }, 1.25), { red: false, blue: true });
  assert.deepEqual(comboAlert({ bid: 1.2, ask: 1.2 }, 1.2), { red: true, blue: true });
  assert.deepEqual(comboAlert({ bid: 1.2, ask: 1.5 }, 1.2 + 1e-10), { red: true, blue: false });
  assert.deepEqual(comboAlert({ bid: 1.2, ask: 1.5 }, 1.2 + 1e-6), { red: false, blue: false });
  assert.deepEqual(comboAlert({ bid: 1.0, ask: 1.5 }, 1.5 - 1e-10), { red: false, blue: true });
  assert.deepEqual(comboAlert({ bid: 1.0, ask: 1.5 }, 1.5 - 1e-6), { red: false, blue: false });
  assert.deepEqual(comboAlert({ bid: null, ask: 0.9 }, 1.0), { red: false, blue: true });
  assert.deepEqual(comboAlert({ bid: 1.1, ask: null }, 1.0), { red: true, blue: false });
  assert.deepEqual(comboAlert({ bid: -0.4, ask: -0.1 }, -0.05), { red: false, blue: true });
  assert.deepEqual(comboAlert({ bid: -0.4, ask: -0.1 }, -0.5), { red: true, blue: false });
});

function build(...cells) {
  return structureFromCells(cells.reduce((acc, c) => toggleCell(acc, c), []));
}

test("click-to-build: one click is a single option", () => {
  assert.deepEqual(build(cell(370, "call")), single("call", 370));
  assert.equal(structureFromCells([]), null);
});

test("click-to-build: two same-type clicks make a debit vertical in either click order", () => {
  assert.deepEqual(build(cell(380, "call"), cell(370, "call")), vertical("call", 370, 380));
  assert.deepEqual(build(cell(370, "call"), cell(380, "call")).legs, [leg(370, "call", 1), leg(380, "call", -1)]);
  assert.deepEqual(build(cell(360, "put"), cell(370, "put")).legs, [leg(370, "put", 1), leg(360, "put", -1)]);
  assert.equal(build(cell(360, "put"), cell(370, "put")).label, "P 360/370 vert");
});

test("click-to-build: three same-type clicks make a 1:−2:1 fly sorted by strike", () => {
  const fly = build(cell(390, "put"), cell(370, "put"), cell(380, "put"));
  assert.deepEqual(fly.legs, [leg(370, "put", 1), leg(380, "put", -2), leg(390, "put", 1)]);
  assert.equal(fly.label, "P 370/380/390 fly");
  const uneven = build(cell(370, "call"), cell(380, "call"), cell(400, "call"));
  assert.deepEqual(uneven.legs.map((l) => l.ratio), [1, -2, 1]);
  assert.equal(uneven.label, "+1 C370 −2 C380 +1 C400");
});

test("click-to-build: mixed types recognize straddles and strangles, else +1 each", () => {
  assert.deepEqual(build(cell(370, "put"), cell(370, "call")), straddle(370));
  assert.deepEqual(build(cell(380, "call"), cell(360, "put")), strangle(360, 380));
  assert.deepEqual(build(cell(360, "call"), cell(380, "put")).legs, [leg(360, "call", 1), leg(380, "put", 1)]);
  const three = build(cell(360, "put"), cell(370, "call"), cell(380, "call"));
  assert.deepEqual(three.legs, [leg(360, "put", 1), leg(370, "call", 1), leg(380, "call", 1)]);
});

test("click-to-build: clicking a selected cell removes it, and a 4th click starts over", () => {
  let cells = [cell(360, "call"), cell(370, "call"), cell(380, "call")].reduce((acc, c) => toggleCell(acc, c), []);
  cells = toggleCell(cells, cell(370, "call"));
  assert.deepEqual(cells, [cell(360, "call"), cell(380, "call")]);
  assert.deepEqual(structureFromCells(cells), vertical("call", 360, 380));
  cells = toggleCell(cells, cell(370, "call"));
  cells = toggleCell(cells, cell(400, "put"));
  assert.deepEqual(cells, [cell(400, "put")]);
  assert.deepEqual(toggleCell([cell(400, "put")], cell(400, "put")), []);
});
