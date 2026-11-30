import { test } from "node:test";
import assert from "node:assert/strict";
import { matchOrder, packageQuote, consumeFill, bookFromQuotes, bookFromBoard, bookQuote } from "../../public/js/engine/matching.js";

function q(strike, type, bid, bidSize, ask, askSize) {
  return { strike, type, bid, bidSize, ask, askSize };
}

function book(...quotes) {
  return bookFromQuotes(quotes);
}

function single(side, size, limit, strike = 370, type = "call") {
  return { step: 1, id: 7, kind: "option", legs: [{ strike, type, ratio: 1 }], side, size, limit, label: "C 370" };
}

function summary(fills) {
  return fills.map((f) => ({ who: f.counterparty, qty: f.qty, price: Number(f.price.toFixed(6)) }));
}

const CASES = [
  {
    name: "buy, only the player crosses",
    order: single("buy", 5, 5.0),
    player: book(q(370, "call", 4.5, 20, 4.9, 20)),
    competitor: book(q(370, "call", 4.4, 10, 5.1, 10)),
    expected: [{ who: "player", qty: 5, price: 4.9 }],
  },
  {
    name: "sell, only the player crosses",
    order: single("sell", 5, 4.4),
    player: book(q(370, "call", 4.5, 20, 4.9, 20)),
    competitor: book(q(370, "call", 4.3, 10, 5.1, 10)),
    expected: [{ who: "player", qty: 5, price: 4.5 }],
  },
  {
    name: "buy, competitor better gets filled first",
    order: single("buy", 5, 5.0),
    player: book(q(370, "call", 4.5, 20, 4.95, 20)),
    competitor: book(q(370, "call", 4.4, 10, 4.85, 10)),
    expected: [{ who: "competitor", qty: 5, price: 4.85 }],
  },
  {
    name: "sell, competitor better gets filled first",
    order: single("sell", 5, 4.0),
    player: book(q(370, "call", 4.5, 20, 4.95, 20)),
    competitor: book(q(370, "call", 4.6, 10, 5.1, 10)),
    expected: [{ who: "competitor", qty: 5, price: 4.6 }],
  },
  {
    name: "tie goes to the player",
    order: single("buy", 5, 5.0),
    player: book(q(370, "call", 4.5, 20, 4.9, 20)),
    competitor: book(q(370, "call", 4.5, 10, 4.9, 10)),
    expected: [{ who: "player", qty: 5, price: 4.9 }],
  },
  {
    name: "partial fill with the remainder to the other side",
    order: single("buy", 25, 5.0),
    player: book(q(370, "call", 4.5, 20, 4.9, 20)),
    competitor: book(q(370, "call", 4.4, 10, 5.0, 10)),
    expected: [{ who: "player", qty: 20, price: 4.9 }, { who: "competitor", qty: 5, price: 5.0 }],
  },
  {
    name: "competitor first, remainder to the player",
    order: single("sell", 18, 4.0),
    player: book(q(370, "call", 4.5, 20, 4.9, 20)),
    competitor: book(q(370, "call", 4.6, 10, 5.0, 10)),
    expected: [{ who: "competitor", qty: 10, price: 4.6 }, { who: "player", qty: 8, price: 4.5 }],
  },
  {
    name: "remainder goes unfilled when the other side does not cross",
    order: single("buy", 30, 4.95),
    player: book(q(370, "call", 4.5, 20, 4.9, 20)),
    competitor: book(q(370, "call", 4.4, 10, 5.0, 10)),
    expected: [{ who: "player", qty: 20, price: 4.9 }],
  },
  {
    name: "no cross is no trade",
    order: single("buy", 5, 4.8),
    player: book(q(370, "call", 4.5, 20, 4.9, 20)),
    competitor: book(q(370, "call", 4.4, 10, 5.0, 10)),
    expected: [],
  },
  {
    name: "a '—' bid (size 0) cannot be sold to",
    order: single("sell", 5, 0.05),
    player: book(q(370, "call", 0, 0, 0.1, 20)),
    competitor: book(),
    expected: [],
  },
  {
    name: "a pulled quote cannot fill",
    order: single("buy", 5, 9),
    player: book(q(370, "call", null, 0, null, 0)),
    competitor: book(),
    expected: [],
  },
  {
    name: "the limit is inclusive",
    order: single("sell", 5, 4.5),
    player: book(q(370, "call", 4.5, 20, 4.9, 20)),
    competitor: book(),
    expected: [{ who: "player", qty: 5, price: 4.5 }],
  },
];

for (const c of CASES) {
  test(`matchOrder: ${c.name}`, () => {
    assert.deepEqual(summary(matchOrder(c.order, c.player, c.competitor)), c.expected);
  });
}

const FLY_LEGS = [
  { strike: 360, type: "call", ratio: 1 },
  { strike: 370, type: "call", ratio: -2 },
  { strike: 380, type: "call", ratio: 1 },
];

function fly(side, size, limit) {
  return { step: 3, id: 9, kind: "spread", legs: FLY_LEGS, side, size, limit, label: "C 360/370/380 fly" };
}

const FLY_PLAYER = book(
  q(360, "call", 10.0, 20, 10.5, 20),
  q(370, "call", 5.0, 15, 5.4, 20),
  q(380, "call", 2.0, 20, 2.3, 9),
);

test("butterfly 1:-2:1, customer buys: legs priced in the trade's direction, size = min floor(size/|ratio|)", () => {
  const quote = packageQuote(FLY_PLAYER, FLY_LEGS, "buy");
  assert.deepEqual(quote.legPrices, [10.5, 5.0, 2.3]);
  assert.ok(Math.abs(quote.price - (10.5 - 2 * 5.0 + 2.3)) < 1e-12);
  assert.equal(quote.size, Math.min(20, Math.floor(15 / 2), 9));
  const fills = matchOrder(fly("buy", 30, 3.0), FLY_PLAYER, book());
  assert.equal(fills.length, 1);
  assert.equal(fills[0].qty, 7);
  assert.deepEqual(fills[0].legs.map((leg) => leg.price), [10.5, 5.0, 2.3]);
});

test("butterfly 1:-2:1, customer sells: positive legs at the bid, the -2 leg at the ask", () => {
  const quote = packageQuote(FLY_PLAYER, FLY_LEGS, "sell");
  assert.deepEqual(quote.legPrices, [10.0, 5.4, 2.0]);
  assert.ok(Math.abs(quote.price - (10.0 - 2 * 5.4 + 2.0)) < 1e-12);
  assert.equal(quote.size, 10);
  assert.deepEqual(matchOrder(fly("sell", 5, 1.3), FLY_PLAYER, book()), []);
  assert.equal(matchOrder(fly("sell", 5, 1.1), FLY_PLAYER, book())[0].qty, 5);
});

test("spread: a competitor missing a leg cannot quote it, so the player fills alone", () => {
  const competitor = book(q(360, "call", 10.2, 10, 10.3, 10), q(370, "call", 5.2, 10, 5.3, 10));
  assert.equal(packageQuote(competitor, FLY_LEGS, "buy"), null);
  const fills = matchOrder(fly("buy", 5, 3.0), FLY_PLAYER, competitor);
  assert.deepEqual(summary(fills), [{ who: "player", qty: 5, price: 2.8 }]);
});

test("spread: a competitor missing a leg and a player that does not cross is no trade", () => {
  const competitor = book(q(360, "call", 10.2, 10, 10.3, 10), q(370, "call", 5.2, 10, 5.3, 10));
  assert.deepEqual(matchOrder(fly("buy", 5, 2.7), FLY_PLAYER, competitor), []);
});

test("spread: competitor quoting every leg can win the package", () => {
  const competitor = book(q(360, "call", 10.2, 10, 10.3, 10), q(370, "call", 5.1, 10, 5.3, 10), q(380, "call", 2.0, 10, 2.2, 10));
  const fills = matchOrder(fly("buy", 8, 3.0), FLY_PLAYER, competitor);
  assert.deepEqual(summary(fills), [{ who: "competitor", qty: 5, price: 2.3 }, { who: "player", qty: 3, price: 2.8 }]);
});

test("a fill carries the order's id, step, label, side and counterparty", () => {
  const [fill] = matchOrder(single("buy", 5, 5.0), book(q(370, "call", 4.5, 20, 4.9, 20)), book());
  assert.deepEqual(
    { orderId: fill.orderId, step: fill.step, label: fill.label, kind: fill.kind, customerSide: fill.customerSide, counterparty: fill.counterparty },
    { orderId: 7, step: 1, label: "C 370", kind: "option", customerSide: "buy", counterparty: "player" },
  );
});

test("consumeFill depletes the side that was hit, by qty·|ratio| per leg, without mutating the book", () => {
  const before = FLY_PLAYER;
  const [fill] = matchOrder(fly("buy", 4, 3.0), before, book());
  const after = consumeFill(before, fill);
  assert.equal(bookQuote(after, 360, "call").askSize, 16);
  assert.equal(bookQuote(after, 370, "call").bidSize, 7);
  assert.equal(bookQuote(after, 380, "call").askSize, 5);
  assert.equal(bookQuote(after, 370, "call").askSize, 20);
  assert.equal(bookQuote(before, 370, "call").bidSize, 15);
  assert.equal(packageQuote(after, FLY_LEGS, "buy").size, 3);
});

test("bookFromBoard keys both sides of every strike", () => {
  const side = { bid: 1, bidSize: 2, ask: 1.1, askSize: 2 };
  const b = bookFromBoard([{ strike: 370, call: side, put: { ...side, bid: 3 } }]);
  assert.equal(bookQuote(b, 370, "put").bid, 3);
  assert.equal(bookQuote(b, 370, "call").strike, 370);
  assert.equal(bookQuote(b, 380, "call"), null);
});

test("matchOrder rejects malformed orders", () => {
  assert.throws(() => matchOrder({ ...single("buy", 5, 5), side: "hold" }, book(), book()), /side/);
  assert.throws(() => matchOrder({ ...single("buy", 5, 5), size: 0 }, book(), book()), /size/);
  assert.throws(() => matchOrder({ ...single("buy", 5, 5), limit: NaN }, book(), book()), /limit/);
});
