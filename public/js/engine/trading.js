import { black76, roundToTick } from "./pricing.js";
import { nodeVolDecimalAt } from "./nodecurve.js";
import { quoteBoard } from "./state.js";
import { applyFill, aggregateGreeks } from "./positions.js";
import { bookFromBoard, bookFromQuotes, quotesFromBook, bookQuote, matchOrder, consumeFill } from "./matching.js";

function opposite(side) {
  return side === "buy" ? "sell" : "buy";
}

function letter(type) {
  return type === "call" ? "C" : "P";
}

function sideSign(side) {
  return side === "buy" ? 1 : -1;
}

function playerTheo(ctx, strike, type) {
  const r = ctx.scenario.time.rate;
  return black76(type, ctx.F, strike, ctx.tYears, r, nodeVolDecimalAt(ctx.player.nodeVolPts, strike, ctx.F, ctx.tYears)).price;
}

export function fillEvent({ step, source, orderId = null, label, trade, legTheos, multiplier }) {
  const sign = sideSign(trade.playerSide);
  const legs = trade.legs.map((leg, i) => ({ ...leg, theo: legTheos[i] }));
  const theo = legs.reduce((sum, leg) => sum + leg.ratio * leg.theo, 0);
  const price = legs.reduce((sum, leg) => sum + leg.ratio * leg.price, 0);
  const edgeDollars = legs.reduce((sum, leg) => sum + leg.ratio * (leg.theo - leg.price), 0) * sign * trade.qty * multiplier;
  return { type: "fill", step, source, orderId, label, playerSide: trade.playerSide, qty: trade.qty, price, theo, edgeDollars, legs };
}

function marketTradeEvent({ step, orderId = null, label, kind, aggressor, aggressorSide, counterparty, qty, price }) {
  return { type: "marketTrade", step, orderId, label, kind, aggressor, aggressorSide, counterparty, qty, price };
}

function rejected(ctx, step, action, reason) {
  return { ctx, events: [{ type: "actionRejected", step, action, reason }] };
}

function hitCompetitor(ctx, action, step) {
  const { strike, type, side, size } = action.payload;
  const multiplier = ctx.scenario.options.multiplier;
  const book = bookFromQuotes(ctx.competitorQuotes);
  const quote = bookQuote(book, strike, type);
  const price = side === "buy" ? quote?.ask : quote?.bid;
  const available = side === "buy" ? quote?.askSize : quote?.bidSize;
  if (!quote || !(available > 0) || !Number.isFinite(price)) return rejected(ctx, step, action, "The competitor has no quote there");
  const qty = Math.min(size, available);
  const legs = [{ type, strike, ratio: 1, price }];
  const trade = { playerSide: side, qty, legs };
  const label = `${letter(type)} ${strike}`;
  const next = {
    ...ctx,
    positions: applyFill(ctx.positions, trade, multiplier),
    competitorQuotes: quotesFromBook(consumeFill(book, { customerSide: side, qty, legs })),
  };
  const events = [
    fillEvent({ step, source: "hitCompetitor", label, trade, legTheos: [playerTheo(ctx, strike, type)], multiplier }),
    marketTradeEvent({ step, label, kind: "option", aggressor: "player", aggressorSide: side, counterparty: "competitor", qty, price }),
  ];
  return { ctx: next, events };
}

export function futuresPrice(F, side, underlying) {
  const mid = roundToTick(F, underlying.futuresTick, "nearest");
  return side === "buy" ? mid + underlying.futuresHalfSpread : mid - underlying.futuresHalfSpread;
}

function tradeFutures(ctx, side, qty, step, source) {
  const { underlying, options } = ctx.scenario;
  const price = futuresPrice(ctx.F, side, underlying);
  const trade = { playerSide: side, qty, legs: [{ type: "future", strike: null, ratio: 1, price }] };
  const event = fillEvent({ step, source, label: `${underlying.symbol} fut`, trade, legTheos: [ctx.F], multiplier: options.multiplier });
  return { ctx: { ...ctx, positions: applyFill(ctx.positions, trade, options.multiplier) }, events: [event] };
}

export function deltaAt(ctx) {
  const { time, options } = ctx.scenario;
  const rows = quoteBoard(ctx.player, ctx.F, ctx.tYears, time.rate, ctx.strikes, options.optionTick);
  return aggregateGreeks(ctx.positions, rows, ctx.F, options.multiplier).deltaContracts;
}

export function flattenQty(deltaContracts) {
  const qty = Math.round(-deltaContracts);
  return qty === 0 ? 0 : qty;
}

function flattenDelta(ctx, action, step) {
  const qty = flattenQty(deltaAt(ctx));
  if (qty === 0) return rejected(ctx, step, action, "Delta is already flat");
  return tradeFutures(ctx, qty > 0 ? "buy" : "sell", Math.abs(qty), step, "flattenDelta");
}

export function liveCombos(ctx) {
  const { tape, step, comboUsed, scenario } = ctx;
  const maxTtlSteps = scenario.restingCombos.ttlSteps[1];
  const live = [];
  for (let posted = Math.max(0, step - maxTtlSteps + 1); posted <= step; posted++) {
    for (const combo of tape.restingCombos.get(posted) ?? []) {
      const lastStep = posted + combo.ttlSteps - 1;
      const size = combo.size - (comboUsed[combo.id] ?? 0);
      if (lastStep < step || size <= 0) continue;
      live.push({ id: combo.id, spread: combo.spread, bid: combo.bid, ask: combo.ask, size, postedStep: posted, stepsLeft: lastStep - step + 1 });
    }
  }
  return live;
}

export function recentSpreadOrders(tape, step, lookbackSteps) {
  const orders = [];
  for (let s = Math.max(1, step - lookbackSteps + 1); s <= step; s++) {
    for (const order of tape.orders.get(s) ?? []) {
      if (order.kind === "spread") orders.push(order);
    }
  }
  return orders;
}

function comboLegs(ctx, legs, price) {
  const theos = legs.map((leg) => playerTheo(ctx, leg.strike, leg.type));
  const others = legs.slice(1).reduce((sum, leg, i) => sum + leg.ratio * theos[i + 1], 0);
  const prices = [(price - others) / legs[0].ratio, ...theos.slice(1)];
  return { theos, legs: legs.map((leg, i) => ({ type: leg.type, strike: leg.strike, ratio: leg.ratio, price: prices[i] })) };
}

function tradeCombo(ctx, action, step) {
  const { comboId, side, qty } = action.payload;
  const combo = liveCombos(ctx).find((c) => c.id === comboId);
  if (!combo) return rejected(ctx, step, action, "That combo quote is no longer live");
  const multiplier = ctx.scenario.options.multiplier;
  const filled = Math.min(qty, combo.size);
  const price = side === "buy" ? combo.ask : combo.bid;
  const { theos, legs } = comboLegs(ctx, combo.spread.legs, price);
  const trade = { playerSide: side, qty: filled, legs };
  const label = combo.spread.label;
  const next = {
    ...ctx,
    positions: applyFill(ctx.positions, trade, multiplier),
    comboUsed: { ...ctx.comboUsed, [comboId]: (ctx.comboUsed[comboId] ?? 0) + filled },
  };
  const events = [
    { ...fillEvent({ step, source: "tradeCombo", label, trade, legTheos: theos, multiplier }), price, comboId },
    { ...marketTradeEvent({ step, label, kind: "spread", aggressor: "player", aggressorSide: side, counterparty: "resting", qty: filled, price }), comboId },
  ];
  return { ctx: next, events };
}

export function applyTradeAction(ctx, action, step) {
  switch (action.type) {
    case "hitCompetitor": return hitCompetitor(ctx, action, step);
    case "tradeCombo": return tradeCombo(ctx, action, step);
    case "tradeFutures": return tradeFutures(ctx, action.payload.side, action.payload.qty, step, "futures");
    case "flattenDelta": return flattenDelta(ctx, action, step);
    default: throw new Error(`applyTradeAction: unknown trade action ${action.type}`);
  }
}

function legTheosFromRows(rows, legs) {
  const byStrike = new Map(rows.map((row) => [row.strike, row]));
  return legs.map((leg) => byStrike.get(leg.strike)[leg.type].theo);
}

export function matchOrders(ctx, rows, orders, step) {
  const multiplier = ctx.scenario.options.multiplier;
  let playerBook = bookFromBoard(rows);
  let competitorBook = bookFromQuotes(ctx.competitorQuotes);
  let positions = ctx.positions;
  const events = [];
  for (const order of orders) {
    const fills = matchOrder(order, playerBook, competitorBook);
    if (fills.length === 0) {
      events.push({ type: "noTrade", step, order });
      continue;
    }
    for (const fill of fills) {
      if (fill.counterparty === "player") {
        playerBook = consumeFill(playerBook, fill);
        const trade = { playerSide: opposite(fill.customerSide), qty: fill.qty, legs: fill.legs };
        positions = applyFill(positions, trade, multiplier);
        const legTheos = legTheosFromRows(rows, fill.legs);
        events.push(fillEvent({ step, source: "customer", orderId: order.id, label: order.label, trade, legTheos, multiplier }));
      } else {
        competitorBook = consumeFill(competitorBook, fill);
      }
      events.push(marketTradeEvent({
        step,
        orderId: order.id,
        label: order.label,
        kind: order.kind,
        aggressor: "customer",
        aggressorSide: fill.customerSide,
        counterparty: fill.counterparty,
        qty: fill.qty,
        price: fill.price,
      }));
    }
  }
  return { positions, competitorQuotes: quotesFromBook(competitorBook), events };
}
