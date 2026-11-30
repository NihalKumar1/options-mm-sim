import { test } from "node:test";
import assert from "node:assert/strict";
import { generateScenario } from "../../public/js/engine/scenario.js";
import { buildTape } from "../../public/js/engine/tape.js";
import { initState, step, stateHash, isFinished, boardRows, applyPlayerActions } from "../../public/js/engine/engine.js";
import { roundToTick } from "../../public/js/engine/pricing.js";
import { aggregateGreeks, marksFromBoard, pnl } from "../../public/js/engine/positions.js";
import { applyTradeAction, matchOrders, deltaAt, flattenQty, futuresPrice } from "../../public/js/engine/trading.js";
import { atmStrike } from "../../public/js/engine/strikes.js";
import { loadTemplates, clone } from "./helpers.js";

const templates = loadTemplates();
const SEED = 42;
const scenario = generateScenario(SEED, templates);
const tape = buildTape(scenario, SEED);
const { optionTick, multiplier } = scenario.options;
const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`);

const PULL = { type: "pullAll" };
const futures = (side, qty) => ({ type: "tradeFutures", payload: { side, qty } });
const bump = (field, deltaPts) => ({ type: "bumpVol", payload: { field, deltaPts } });

function eventsOf(result, type) {
  return result.events.filter((e) => e.type === type);
}

function firstQuoted(quotes, field) {
  return quotes.find((q) => q[field] > 0);
}

test("tradeFutures fills at the tick-rounded F ± the half spread and books cash", () => {
  const start = initState(scenario, tape);
  const result = step(start, [PULL, futures("buy", 3), futures("sell", 1)]);
  const [buy, sell] = eventsOf(result, "fill");
  const { futuresTick, futuresHalfSpread } = scenario.underlying;
  const mid = roundToTick(tape.F[0], futuresTick, "nearest");
  close(buy.price, mid + futuresHalfSpread);
  close(sell.price, mid - futuresHalfSpread);
  assert.equal(buy.source, "futures");
  assert.equal(result.state.positions.futures, 2);
  close(result.state.positions.cash, (-3 * buy.price + sell.price) * multiplier);
  close(buy.theo, tape.F[0]);
  close(buy.edgeDollars, (tape.F[0] - buy.price) * 3 * multiplier);
  assert.equal(futuresPrice(370.1, "buy", { futuresTick: 0.25, futuresHalfSpread: 0.25 }), 370.25);
  assert.equal(futuresPrice(370.1, "sell", { futuresTick: 0.25, futuresHalfSpread: 0.25 }), 369.75);
});

test("hitCompetitor trades at the competitor's price up to its size, and a second hit is rejected", () => {
  const start = initState(scenario, tape);
  const quote = firstQuoted(start.competitorQuotes, "askSize");
  const hit = (size) => ({ type: "hitCompetitor", payload: { strike: quote.strike, type: quote.type, side: "buy", size } });
  const result = step(start, [PULL, hit(999), hit(5)]);
  const [fill] = eventsOf(result, "fill");
  assert.equal(fill.source, "hitCompetitor");
  assert.equal(fill.qty, quote.askSize);
  assert.equal(fill.price, quote.ask);
  assert.equal(fill.playerSide, "buy");
  const [print] = eventsOf(result, "marketTrade").filter((e) => e.aggressor === "player");
  assert.deepEqual([print.counterparty, print.qty, print.price], ["competitor", quote.askSize, quote.ask]);
  const [rejection] = eventsOf(result, "actionRejected");
  assert.equal(rejection.action.payload.size, 5);
  const book = quote.type === "call" ? "calls" : "puts";
  assert.equal(result.state.positions[book][quote.strike], quote.askSize);
});

test("hitCompetitor depletes the competitor quote for the rest of the step", () => {
  const start = initState(scenario, tape);
  const quote = firstQuoted(start.competitorQuotes, "bidSize");
  const action = { type: "hitCompetitor", payload: { strike: quote.strike, type: quote.type, side: "sell", size: 4 } };
  const { ctx, events } = applyTradeAction(start, action, 1);
  const after = ctx.competitorQuotes.find((q) => q.strike === quote.strike && q.type === quote.type);
  assert.equal(after.bidSize, quote.bidSize - 4);
  assert.equal(after.askSize, quote.askSize);
  assert.equal(events[0].price, quote.bid);
  assert.equal(start.competitorQuotes.find((q) => q === quote).bidSize, quote.bidSize);
});

test("hitCompetitor where the competitor does not quote is rejected without throwing", () => {
  const start = initState(scenario, tape);
  const action = { type: "hitCompetitor", payload: { strike: start.strikes[0], type: "call", side: "buy", size: 5 } };
  const quoted = start.competitorQuotes.some((q) => q.strike === start.strikes[0]);
  assert.equal(quoted, false);
  const result = step(start, [PULL, action]);
  assert.equal(eventsOf(result, "actionRejected").length, 1);
  assert.deepEqual(result.state.positions.calls, {});
});

test("flattenDelta brings delta within ±0.5 at the price it trades on", () => {
  const start = initState(scenario, tape);
  const K = atmStrike(start.strikes, start.F);
  for (const qty of [37, -23, 3]) {
    const ctx = { ...start, positions: { calls: { [K]: qty }, puts: { [K + start.scenario.options.strikeStep]: 11 }, futures: 4, cash: 0 } };
    const before = deltaAt(ctx);
    const { ctx: after, events } = applyTradeAction(ctx, { type: "flattenDelta" }, 1);
    assert.ok(Math.abs(deltaAt(after)) <= 0.5, `delta ${deltaAt(after)} from ${before}`);
    assert.equal(events[0].source, "flattenDelta");
    assert.equal(after.positions.futures - 4, flattenQty(before));
  }
});

test("flattenDelta rounds to the nearest whole contract and rejects when already flat", () => {
  assert.equal(flattenQty(2.4), -2);
  assert.equal(flattenQty(-2.6), 3);
  assert.equal(flattenQty(2.5), -2);
  assert.equal(flattenQty(0.3), 0);
  const start = initState(scenario, tape);
  const result = step(start, [PULL, { type: "flattenDelta" }]);
  assert.equal(eventsOf(result, "actionRejected")[0].reason, "Delta is already flat");
});

test("flattenDelta after a vol bump in the same queue uses the bumped vol", () => {
  const start = initState(scenario, tape);
  const K = atmStrike(start.strikes, start.F) + 3 * scenario.options.strikeStep;
  const withPosition = { ...start, positions: { calls: { [K]: 200 }, puts: {}, futures: 0, cash: 0 } };
  const bumped = { ...withPosition, player: applyPlayerActions(start.player, [bump("atm", 5)], optionTick) };
  const result = step(withPosition, [PULL, bump("atm", 5), { type: "flattenDelta" }]);
  const [fill] = eventsOf(result, "fill").filter((e) => e.source === "flattenDelta");
  const expected = flattenQty(deltaAt(bumped));
  assert.notEqual(expected, flattenQty(deltaAt(withPosition)));
  assert.equal(fill.playerSide === "buy" ? fill.qty : -fill.qty, expected);
});

test("matching depletes the player's quote within a step and refreshes it next step", () => {
  const start = { ...initState(scenario, tape), competitorQuotes: [] };
  const rows = boardRows(start);
  const K = atmStrike(start.strikes, start.F);
  const ask = rows.find((row) => row.strike === K).call.ask;
  const order = (id) => ({ step: 1, id, kind: "option", legs: [{ strike: K, type: "call", ratio: 1 }], side: "buy", size: 15, limit: ask + 1, label: `C ${K}` });
  const { positions, events } = matchOrders(start, rows, [order(1), order(2), order(3)], 1);
  const fills = events.filter((e) => e.type === "fill").map((e) => e.qty);
  assert.deepEqual(fills, [15, 5]);
  assert.equal(events.filter((e) => e.type === "noTrade").length, 1);
  assert.equal(positions.calls[K], -20);
  const again = matchOrders({ ...start, positions }, rows, [order(4)], 2);
  assert.equal(again.positions.calls[K], -35);
});

test("customer fills record theo at fill and edge captured in dollars", () => {
  let state = initState(scenario, tape);
  const fills = [];
  while (!isFinished(state) && fills.length < 5) {
    const result = step(state);
    state = result.state;
    fills.push(...eventsOf(result, "fill"));
  }
  assert.ok(fills.length > 0);
  for (const fill of fills) {
    const sign = fill.playerSide === "buy" ? 1 : -1;
    close(fill.edgeDollars, sign * fill.qty * (fill.theo - fill.price) * multiplier, 1e-6);
    assert.ok(fill.edgeDollars > 0, "a customer fill at the player's quote is always at or better than theo ± edge");
  }
});

test("engine Greeks and P&L match aggregateGreeks/pnl on the step's board", () => {
  let state = initState(scenario, tape);
  for (let i = 0; i < 80; i++) state = step(state, i === 10 ? [futures("buy", 7)] : []).state;
  const rows = boardRows(state);
  assert.deepEqual(state.greeks, aggregateGreeks(state.positions, rows, state.F, multiplier));
  assert.equal(state.pnlDollars, pnl(state.positions, marksFromBoard(rows, state.F), multiplier));
  assert.equal(state.positions.futures, 7);
});

test("malformed trade actions throw", () => {
  const start = initState(scenario, tape);
  assert.throws(() => step(start, [futures("buy", 0)]), /qty/);
  assert.throws(() => step(start, [futures("hold", 1)]), /side/);
  assert.throws(() => step(start, [{ type: "hitCompetitor", payload: { strike: 370, type: "swap", side: "buy", size: 1 } }]), /type/);
  assert.throws(() => step(start, [{ type: "hitCompetitor", payload: { strike: 370, type: "call", side: "buy", size: 1.5 } }]), /size/);
});

test("replay with trading actions: identical hashes, and the trades happened", () => {
  const quote = tape.competitorQuotes.get(0)[0];
  const script = {
    1: [{ type: "hitCompetitor", payload: { strike: quote.strike, type: quote.type, side: "sell", size: quote.bidSize } }],
    20: [futures("buy", 5)],
    90: [{ type: "flattenDelta" }],
    91: [bump("atm", -0.5), { type: "flattenDelta" }],
  };
  const play = () => {
    let state = initState(scenario, tape);
    const hashes = [stateHash(state)];
    while (!isFinished(state)) {
      state = step(state, script[state.step + 1] ?? []).state;
      hashes.push(stateHash(state));
    }
    return { state, hashes };
  };
  const a = play();
  const b = play();
  assert.deepEqual(a.hashes, b.hashes);
  assert.deepEqual(a.state.positions, b.state.positions);
  assert.notEqual(a.state.positions.futures, 0);
});

function playWrongVol(seed, atmOffsetPts) {
  const informed = clone(generateScenario(seed, templates));
  informed.flow.informedShare = 1;
  const informedTape = buildTape(informed, seed);
  let state = initState(informed, informedTape);
  let buys = 0;
  let sells = 0;
  while (!isFinished(state)) {
    const target = informedTape.trueVol[state.step + 1];
    const current = state.player.volParams;
    const actions = [
      bump("atm", target.atm + atmOffsetPts - current.atm),
      bump("skew", target.skew - current.skew),
      bump("curv", target.curv - current.curv),
    ];
    const result = step(state, actions);
    state = result.state;
    for (const fill of eventsOf(result, "fill")) {
      if (fill.playerSide === "buy") buys += fill.qty;
      else sells += fill.qty;
    }
  }
  const net = [...Object.values(state.positions.calls), ...Object.values(state.positions.puts)].reduce((a, b) => a + b, 0);
  return { net, buys, sells };
}

for (const seed of [1, 2, 3, 42]) {
  test(`wrong vol (seed ${seed}): ATM 2 pts below true with all-informed flow ends net short`, () => {
    const { net, buys, sells } = playWrongVol(seed, -2);
    assert.ok(net < 0, `net calls+puts ${net}`);
    assert.ok(sells > 3 * buys, `sold ${sells} vs bought ${buys}`);
  });
}

test("wrong vol mirror: ATM 2 pts above true with all-informed flow ends net long", () => {
  const { net, buys, sells } = playWrongVol(42, 2);
  assert.ok(net > 0, `net calls+puts ${net}`);
  assert.ok(buys > 3 * sells, `bought ${buys} vs sold ${sells}`);
});
