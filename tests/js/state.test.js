import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { black76, roundToTick, tYearsFromDays } from "../../public/js/engine/pricing.js";
import { nodeVolDecimalAt, nodesFromQuadratic, nodeStrikes, NODE_COUNT } from "../../public/js/engine/nodecurve.js";
import { buildStrikes, atmStrike } from "../../public/js/engine/strikes.js";
import { initPlayerState, quoteBoard, applyAction, isTradeAction } from "../../public/js/engine/state.js";
import { emptyPositions, netByStrike } from "../../public/js/engine/positions.js";

const fixture = JSON.parse(readFileSync(new URL("../../public/scenarios/fixtures/board-test.json", import.meta.url), "utf8"));
const TICK = fixture.options.optionTick;
const F = fixture.underlying.F0;
const tYears = tYearsFromDays(fixture.time.daysAtStart);
const r = fixture.time.rate;
const strikes = buildStrikes(fixture);

function close(actual, expected, tol, label = "") {
  assert.ok(Math.abs(actual - expected) <= tol, `${label} expected ${expected}, got ${actual} (tol ${tol})`);
}

function onTickGrid(x) {
  return Math.abs(x / TICK - Math.round(x / TICK)) < 1e-9;
}

const board = (state) => quoteBoard(state, F, tYears, r, strikes, TICK);
const rowAt = (rows, K) => rows.find((row) => row.strike === K);

test("fixture: 31 strikes centered on F0, concrete numbers", () => {
  assert.equal(strikes.length, 31);
  assert.equal(strikes[0], 220);
  assert.equal(strikes[30], 520);
  assert.equal(atmStrike(strikes, F), strikes[15]);
  assert.equal(fixture.seed, null);
  assert.equal(fixture.templateId, "BOARD_TEST");
  assert.equal(fixture.engineVersion, 1);
  for (const field of ["atm", "skew", "curv"]) assert.ok(Number.isFinite(fixture.openVol[field]));
  assert.equal(fixture.volTickPts, 0.1);
});

test("initPlayerState samples the opening quadratic at the 6 nodes", () => {
  const state = initPlayerState(fixture, tYears);
  assert.deepEqual(state, {
    nodeVolPts: nodesFromQuadratic(fixture.openVol, tYears),
    edge: 0.25,
    edgeOverrides: {},
    quoteSize: 20,
    sizeOverrides: {},
    pulled: false,
  });
  assert.equal(state.nodeVolPts.length, NODE_COUNT);
});

test("initPlayerState rejects a scenario without openVol, playerStart or tYears", () => {
  assert.throws(() => initPlayerState({ playerStart: fixture.playerStart }, tYears));
  assert.throws(() => initPlayerState({ openVol: fixture.openVol }, tYears));
  assert.throws(() => initPlayerState(fixture));
});

test("quoteBoard returns one row per strike, in strike order", () => {
  const rows = board(initPlayerState(fixture, tYears));
  assert.deepEqual(rows.map((row) => row.strike), strikes);
});

test("quoteBoard theos and Greeks match black76 on the player's curve", () => {
  const state = initPlayerState(fixture, tYears);
  for (const row of board(state)) {
    const volDecimal = nodeVolDecimalAt(state.nodeVolPts, row.strike, F, tYears);
    for (const type of ["call", "put"]) {
      const expected = black76(type, F, row.strike, tYears, r, volDecimal);
      const quote = row[type];
      assert.equal(quote.theo, expected.price);
      assert.equal(quote.delta, expected.delta);
      assert.equal(quote.gamma, expected.gamma);
      assert.equal(quote.vegaPerVolPt, expected.vegaPerVolPt);
      assert.equal(quote.thetaPerDay, expected.thetaPerDay);
      close(quote.volPts, volDecimal * 100, 1e-12);
    }
  }
});

test("unit: volPts is in vol points (21), not decimals (0.21)", () => {
  const atmRow = rowAt(board(initPlayerState(fixture, tYears)), 370);
  close(atmRow.call.volPts, 21, 0.01);
  assert.equal(atmRow.put.volPts, atmRow.call.volPts);
});

test("ATM call and put theos are equal when K = F", () => {
  const atmRow = rowAt(board(initPlayerState(fixture, tYears)), 370);
  close(atmRow.call.theo, atmRow.put.theo, 1e-9);
});

test("bid and ask are theo -/+ edge rounded down/up to the tick", () => {
  const state = initPlayerState(fixture, tYears);
  for (const row of board(state)) {
    for (const type of ["call", "put"]) {
      const quote = row[type];
      assert.ok(onTickGrid(quote.ask), `ask ${quote.ask} off grid`);
      assert.ok(onTickGrid(quote.bid), `bid ${quote.bid} off grid`);
      assert.equal(quote.ask, roundToTick(quote.theo + state.edge, TICK, "up"));
      const rawBid = roundToTick(quote.theo - state.edge, TICK, "down");
      assert.equal(quote.bid, rawBid > 0 ? rawBid : 0);
      assert.ok(quote.ask >= quote.theo + state.edge - 1e-9);
      if (quote.bid > 0) assert.ok(quote.bid <= quote.theo - state.edge + 1e-9);
    }
  }
});

test("quotes carry the quote size on both sides when the bid is positive", () => {
  const atmRow = rowAt(board(initPlayerState(fixture, tYears)), 370);
  for (const type of ["call", "put"]) {
    assert.equal(atmRow[type].bidSize, 20);
    assert.equal(atmRow[type].askSize, 20);
  }
});

test("bids that round to <= 0 are floored at 0 with no size; the ask stays quoted", () => {
  const farOtmCall = rowAt(board(initPlayerState(fixture, tYears)), 520).call;
  assert.ok(farOtmCall.theo < 0.25);
  assert.equal(farOtmCall.bid, 0);
  assert.equal(farOtmCall.bidSize, 0);
  assert.ok(farOtmCall.ask > 0);
  assert.equal(farOtmCall.askSize, 20);
  for (const row of board(initPlayerState(fixture, tYears))) {
    for (const type of ["call", "put"]) assert.ok(row[type].bid >= 0);
  }
});

test("pulled blanks every quote but keeps theos and Greeks", () => {
  const live = board(initPlayerState(fixture, tYears));
  const pulled = board({ ...initPlayerState(fixture, tYears), pulled: true });
  pulled.forEach((row, i) => {
    for (const type of ["call", "put"]) {
      assert.equal(row[type].bid, null);
      assert.equal(row[type].ask, null);
      assert.equal(row[type].bidSize, 0);
      assert.equal(row[type].askSize, 0);
      assert.equal(row[type].theo, live[i][type].theo);
      assert.equal(row[type].delta, live[i][type].delta);
    }
  });
});

test("a size override of 0 pulls only that strike", () => {
  const state = { ...initPlayerState(fixture, tYears), sizeOverrides: { 370: 0 } };
  const rows = board(state);
  for (const type of ["call", "put"]) {
    assert.equal(rowAt(rows, 370)[type].bid, null);
    assert.equal(rowAt(rows, 370)[type].askSize, 0);
    assert.equal(rowAt(rows, 380)[type].askSize, 20);
  }
});

test("a size override changes only that strike's sizes", () => {
  const rows = board({ ...initPlayerState(fixture, tYears), sizeOverrides: { 360: 5 } });
  assert.equal(rowAt(rows, 360).call.askSize, 5);
  assert.equal(rowAt(rows, 360).put.bidSize, 5);
  assert.equal(rowAt(rows, 370).call.askSize, 20);
});

test("an edge override widens only that strike", () => {
  const base = board(initPlayerState(fixture, tYears));
  const wide = board({ ...initPlayerState(fixture, tYears), edgeOverrides: { 370: 1 } });
  const K = 370;
  assert.equal(rowAt(wide, K).call.ask, roundToTick(rowAt(base, K).call.theo + 1, TICK, "up"));
  assert.equal(rowAt(wide, K).put.bid, roundToTick(rowAt(base, K).put.theo - 1, TICK, "down"));
  assert.deepEqual(rowAt(wide, 380), rowAt(base, 380));
});

test("an edge below one tick is quoted as one tick", () => {
  const rows = board({ ...initPlayerState(fixture, tYears), edge: 0 });
  const atmCall = rowAt(rows, 370).call;
  assert.equal(atmCall.ask, roundToTick(atmCall.theo + TICK, TICK, "up"));
  assert.equal(atmCall.bid, roundToTick(atmCall.theo - TICK, TICK, "down"));
  assert.ok(atmCall.ask > atmCall.bid);
});

const bumpNodeAction = (node, deltaPts) => ({ type: "bumpVol", payload: { node, deltaPts } });

test("raising every node raises every theo", () => {
  const state = initPlayerState(fixture, tYears);
  const base = board(state);
  const bumped = Array.from({ length: NODE_COUNT }, (_, node) => node).reduce((s, node) => applyAction(s, bumpNodeAction(node, 0.1), TICK), state);
  const nodeKs = nodeStrikes(state.nodeVolPts, F, tYears);
  board(bumped).forEach((row, i) => {
    if (row.strike < nodeKs[0] || row.strike > nodeKs[NODE_COUNT - 1]) return;
    close(row.call.volPts, base[i].call.volPts + 0.1, 0.05, `vol ${row.strike}`);
    assert.ok(row.call.theo > base[i].call.theo, `call ${row.strike}`);
    assert.ok(row.put.theo > base[i].put.theo, `put ${row.strike}`);
  });
});

test("raising the 5Δ put node richens low strikes and leaves high strikes alone", () => {
  const state = initPlayerState(fixture, tYears);
  const base = board(state);
  const up = board(applyAction(state, bumpNodeAction(0, 0.5), TICK));
  assert.ok(rowAt(up, 260).put.theo > rowAt(base, 260).put.theo);
  close(rowAt(up, 420).call.theo, rowAt(base, 420).call.theo, 1e-12);
  close(rowAt(up, 370).call.theo, rowAt(base, 370).call.theo, 1e-12);
});

test("quoteBoard rejects bad inputs", () => {
  const state = initPlayerState(fixture, tYears);
  assert.throws(() => quoteBoard(state, NaN, tYears, r, strikes, TICK));
  assert.throws(() => quoteBoard(state, F, tYears, r, strikes, 0));
  assert.throws(() => quoteBoard(state, F, tYears, r, "strikes", TICK));
});

test("applyAction bumpVol moves one node by deltaPts", () => {
  const state = initPlayerState(fixture, tYears);
  const next = applyAction(state, bumpNodeAction(4, -0.05), TICK);
  close(next.nodeVolPts[4], state.nodeVolPts[4] - 0.05, 1e-12);
  next.nodeVolPts.forEach((pts, i) => {
    if (i !== 4) assert.equal(pts, state.nodeVolPts[i]);
  });
  assert.deepEqual(state.nodeVolPts, nodesFromQuadratic(fixture.openVol, tYears));
});

test("applyAction setEdge clamps to one tick", () => {
  const state = initPlayerState(fixture, tYears);
  assert.equal(applyAction(state, { type: "setEdge", payload: { edge: 0.4 } }, TICK).edge, 0.4);
  assert.equal(applyAction(state, { type: "setEdge", payload: { edge: 0.01 } }, TICK).edge, TICK);
  assert.equal(applyAction(state, { type: "setEdge", payload: { edge: -1 } }, TICK).edge, TICK);
  assert.throws(() => applyAction(state, { type: "setEdge", payload: { edge: NaN } }, TICK));
});

test("applyAction setQuoteSize accepts whole contracts >= 0 only", () => {
  const state = initPlayerState(fixture, tYears);
  assert.equal(applyAction(state, { type: "setQuoteSize", payload: { size: 0 } }, TICK).quoteSize, 0);
  assert.equal(applyAction(state, { type: "setQuoteSize", payload: { size: 35 } }, TICK).quoteSize, 35);
  assert.throws(() => applyAction(state, { type: "setQuoteSize", payload: { size: -1 } }, TICK));
  assert.throws(() => applyAction(state, { type: "setQuoteSize", payload: { size: 2.5 } }, TICK));
});

test("applyAction strike overrides set, clamp, and clear", () => {
  const state = initPlayerState(fixture, tYears);
  const set = applyAction(state, { type: "setStrikeOverride", payload: { strike: 380, edge: 0.01, size: 7 } }, TICK);
  assert.deepEqual(set.edgeOverrides, { 380: TICK });
  assert.deepEqual(set.sizeOverrides, { 380: 7 });
  const sizeOnly = applyAction(state, { type: "setStrikeOverride", payload: { strike: 390, size: 0 } }, TICK);
  assert.deepEqual(sizeOnly.edgeOverrides, {});
  assert.deepEqual(sizeOnly.sizeOverrides, { 390: 0 });
  const cleared = applyAction(set, { type: "clearStrikeOverride", payload: { strike: 380 } }, TICK);
  assert.deepEqual(cleared.edgeOverrides, {});
  assert.deepEqual(cleared.sizeOverrides, {});
  assert.deepEqual(set.edgeOverrides, { 380: TICK });
  assert.throws(() => applyAction(state, { type: "setStrikeOverride", payload: { strike: 380, size: -2 } }, TICK));
});

test("applyAction pullAll and requote toggle the kill switch; requote keeps size-0 overrides", () => {
  const state = applyAction(initPlayerState(fixture, tYears), { type: "setStrikeOverride", payload: { strike: 370, size: 0 } }, TICK);
  const pulled = applyAction(state, { type: "pullAll" }, TICK);
  assert.equal(pulled.pulled, true);
  const requoted = applyAction(pulled, { type: "requote" }, TICK);
  assert.equal(requoted.pulled, false);
  assert.deepEqual(requoted.sizeOverrides, { 370: 0 });
  assert.equal(rowAt(board(requoted), 370).call.bid, null);
  assert.equal(rowAt(board(requoted), 380).call.askSize, 20);
});

test("applyAction never mutates its input", () => {
  const state = initPlayerState(fixture, tYears);
  const snapshot = structuredClone(state);
  applyAction(state, bumpNodeAction(2, 1), TICK);
  applyAction(state, { type: "setStrikeOverride", payload: { strike: 370, edge: 1, size: 1 } }, TICK);
  applyAction(state, { type: "pullAll" }, TICK);
  assert.deepEqual(state, snapshot);
});

test("applyAction rejects unknown types and bad vol nodes", () => {
  const state = initPlayerState(fixture, tYears);
  assert.throws(() => applyAction(state, { type: "nope" }, TICK));
  assert.throws(() => applyAction(state, { type: "bumpVol", payload: { field: "atm", deltaPts: 1 } }, TICK), /node/);
  assert.throws(() => applyAction(state, bumpNodeAction(6, 1), TICK), /node/);
  assert.throws(() => applyAction(state, bumpNodeAction(0, Number.NaN), TICK), /deltaPts/);
  assert.throws(() => applyAction(state, { type: "pullAll" }, 0));
});

test("emptyPositions and netByStrike give T Pos = calls + puts", () => {
  const positions = emptyPositions();
  assert.deepEqual(positions, { calls: {}, puts: {}, futures: 0, cash: 0 });
  assert.deepEqual(netByStrike(positions, 370), { net: 0, calls: 0, puts: 0 });
  positions.calls[370] = 5;
  positions.puts[370] = -8;
  assert.deepEqual(netByStrike(positions, 370), { net: -3, calls: 5, puts: -8 });
});

test("quoteBoard rows no longer carry a slope Greek", () => {
  const row = rowAt(board(initPlayerState(fixture, tYears)), 400);
  for (const type of ["call", "put"]) assert.equal(row[type].slopePerSkewPt, undefined);
});

test("trade actions are validated by applyAction and leave the player state unchanged", () => {
  const state = initPlayerState(fixture, tYears);
  const valid = [
    { type: "hitCompetitor", payload: { strike: 370, type: "put", side: "sell", size: 10 } },
    { type: "tradeFutures", payload: { side: "buy", qty: 3 } },
  ];
  for (const action of valid) {
    assert.ok(isTradeAction(action.type));
    assert.equal(applyAction(state, action, TICK), state);
  }
  assert.equal(isTradeAction("bumpVol"), false);
  assert.equal(isTradeAction("flattenDelta"), false);
  assert.throws(() => applyAction(state, { type: "flattenDelta" }, TICK), /unknown action type flattenDelta/);
  assert.throws(() => applyAction(state, { type: "hitCompetitor", payload: { strike: 370, type: "put", side: "lift", size: 10 } }, TICK), /side/);
  assert.throws(() => applyAction(state, { type: "hitCompetitor", payload: { strike: "x", type: "put", side: "buy", size: 10 } }, TICK), /strike/);
  assert.throws(() => applyAction(state, { type: "tradeFutures", payload: { side: "buy", qty: -1 } }, TICK), /qty/);
});
