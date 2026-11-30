import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyPositions, applyFill, aggregateGreeks, marksFromBoard, pnl, netByStrike } from "../../public/js/engine/positions.js";

const MULT = 100;
const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`);

function option(type, strike, playerSide, qty, price) {
  return { playerSide, qty, legs: [{ type, strike, ratio: 1, price }] };
}

function futures(playerSide, qty, price) {
  return { playerSide, qty, legs: [{ type: "future", strike: null, ratio: 1, price }] };
}

test("applyFill: buying an option adds position and pays cash in dollars", () => {
  const p = applyFill(emptyPositions(), option("call", 370, "buy", 5, 4.9), MULT);
  assert.equal(p.calls[370], 5);
  close(p.cash, -5 * 4.9 * 100);
});

test("applyFill: selling an option goes short and receives cash", () => {
  const p = applyFill(emptyPositions(), option("put", 360, "sell", 3, 2.5), MULT);
  assert.equal(p.puts[360], -3);
  close(p.cash, 750);
});

test("applyFill: a spread fill moves each leg by qty·ratio with per-leg prices", () => {
  const trade = {
    playerSide: "sell",
    qty: 4,
    legs: [
      { type: "call", strike: 360, ratio: 1, price: 10.5 },
      { type: "call", strike: 370, ratio: -2, price: 5.0 },
      { type: "call", strike: 380, ratio: 1, price: 2.3 },
    ],
  };
  const p = applyFill(emptyPositions(), trade, MULT);
  assert.deepEqual(p.calls, { 360: -4, 370: 8, 380: -4 });
  close(p.cash, 4 * (10.5 - 2 * 5.0 + 2.3) * 100);
});

test("applyFill: futures update the futures position and cash", () => {
  let p = applyFill(emptyPositions(), futures("buy", 10, 370.25), MULT);
  p = applyFill(p, futures("sell", 4, 371.0), MULT);
  assert.equal(p.futures, 6);
  close(p.cash, -10 * 370.25 * 100 + 4 * 371.0 * 100);
});

test("applyFill: a closed position disappears and the input is not mutated", () => {
  const start = applyFill(emptyPositions(), option("call", 370, "buy", 5, 4.9), MULT);
  const closed = applyFill(start, option("call", 370, "sell", 5, 5.0), MULT);
  assert.deepEqual(closed.calls, {});
  close(closed.cash, 50);
  assert.equal(start.calls[370], 5);
  assert.deepEqual(netByStrike(closed, 370), { net: 0, calls: 0, puts: 0 });
});

test("applyFill rejects malformed trades", () => {
  assert.throws(() => applyFill(emptyPositions(), option("call", 370, "hold", 1, 1), MULT), /playerSide/);
  assert.throws(() => applyFill(emptyPositions(), option("call", 370, "buy", 0, 1), MULT), /qty/);
  assert.throws(() => applyFill(emptyPositions(), option("swap", 370, "buy", 1, 1), MULT), /type/);
  assert.throws(() => applyFill(emptyPositions(), option("call", 370, "buy", 1, NaN), MULT), /price/);
});

function side(theo, delta, gamma, vegaPerVolPt, slopePerSkewPt, thetaPerDay) {
  return { theo, delta, gamma, vegaPerVolPt, slopePerSkewPt, thetaPerDay };
}

const ROWS = [
  { strike: 360, call: side(14, 0.7, 0.01, 0.6, -0.05, -0.04), put: side(4.5, -0.29, 0.01, 0.6, 0.05, -0.03) },
  { strike: 370, call: side(9, 0.5, 0.012, 0.7, 0.01, -0.05), put: side(8.9, -0.49, 0.012, 0.7, -0.01, -0.05) },
];

const PORTFOLIO = { calls: { 360: 10, 370: -20 }, puts: { 360: 5 }, futures: 3, cash: -1234 };

test("aggregateGreeks matches a hand-computed portfolio", () => {
  const g = aggregateGreeks(PORTFOLIO, ROWS, 370, MULT);
  const delta = 10 * 0.7 - 20 * 0.5 + 5 * -0.29 + 3;
  const gamma = 10 * 0.01 - 20 * 0.012 + 5 * 0.01;
  close(g.deltaContracts, delta);
  close(g.deltaContracts, -1.45);
  close(g.gammaContractsPerPt, gamma);
  close(g.gammaContractsPerPt, -0.09);
  close(g.dollarGammaPerPct, -0.09 * 370 * 370 / 100 * 100);
  close(g.vegaDollarsPerVolPt, (10 * 0.6 - 20 * 0.7 + 5 * 0.6) * 100);
  close(g.vegaDollarsPerVolPt, -500);
  close(g.slopeDollarsPerSkewPt, (10 * -0.05 - 20 * 0.01 + 5 * 0.05) * 100);
  close(g.thetaDollarsPerDay, (10 * -0.04 - 20 * -0.05 + 5 * -0.03) * 100);
  close(g.thetaDollarsPerDay, 45);
});

test("unit: delta is in futures-equivalent contracts and includes the futures position", () => {
  const onlyFutures = { ...PORTFOLIO, calls: {}, puts: {}, futures: -7 };
  assert.equal(aggregateGreeks(onlyFutures, ROWS, 370, MULT).deltaContracts, -7);
  const g = aggregateGreeks({ calls: { 370: 10 }, puts: {}, futures: -5, cash: 0 }, ROWS, 370, MULT);
  close(g.deltaContracts, 0);
});

test("unit: $Gamma = Γ·F²/100·multiplier; vega, slope, theta are points × multiplier", () => {
  const g = aggregateGreeks({ calls: { 370: 1 }, puts: {}, futures: 0, cash: 0 }, ROWS, 400, 50);
  close(g.dollarGammaPerPct, 0.012 * 400 * 400 / 100 * 50);
  close(g.vegaDollarsPerVolPt, 0.7 * 50);
  close(g.slopeDollarsPerSkewPt, 0.01 * 50);
  close(g.thetaDollarsPerDay, -0.05 * 50);
});

test("aggregateGreeks throws for a position with no board row", () => {
  assert.throws(() => aggregateGreeks({ calls: { 999: 1 }, puts: {}, futures: 0, cash: 0 }, ROWS, 370, MULT), /999/);
});

test("pnl at a known mark: cash + Σ position·theo·mult + futures·F·mult", () => {
  const marks = marksFromBoard(ROWS, 371);
  const expected = -1234 + (10 * 14 - 20 * 9 + 5 * 4.5) * 100 + 3 * 371 * 100;
  close(pnl(PORTFOLIO, marks, MULT), expected);
});

test("pnl round trip: buy at theo, mark at theo → zero; sell above theo → edge captured", () => {
  const marks = marksFromBoard(ROWS, 370);
  close(pnl(applyFill(emptyPositions(), option("call", 370, "buy", 5, 9), MULT), marks, MULT), 0);
  close(pnl(applyFill(emptyPositions(), option("call", 370, "sell", 5, 9.25), MULT), marks, MULT), 125);
  close(pnl(applyFill(emptyPositions(), futures("buy", 2, 370.25), MULT), marks, MULT), -50);
});
