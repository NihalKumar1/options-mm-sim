export const PRICE_EPS = 1e-9;

const SIDES = ["buy", "sell"];

function keyOf(strike, type) {
  return `${strike}:${type}`;
}

function requireOrder(order) {
  if (!order || !SIDES.includes(order.side)) throw new Error(`matchOrder: order.side must be buy or sell, got ${order?.side}`);
  if (!Number.isInteger(order.size) || order.size <= 0) throw new Error(`matchOrder: order.size must be a whole number > 0, got ${order.size}`);
  if (!Number.isFinite(order.limit)) throw new Error(`matchOrder: order.limit must be finite, got ${order.limit}`);
  if (!Array.isArray(order.legs) || order.legs.length === 0) throw new Error("matchOrder: order.legs must be a non-empty array");
  for (const leg of order.legs) {
    if (!Number.isInteger(leg.ratio) || leg.ratio === 0) throw new Error(`matchOrder: leg ratio must be a non-zero whole number, got ${leg.ratio}`);
  }
}

export function bookFromBoard(rows) {
  const book = new Map();
  for (const row of rows) {
    for (const type of ["call", "put"]) {
      const { bid, bidSize, ask, askSize } = row[type];
      book.set(keyOf(row.strike, type), { strike: row.strike, type, bid, bidSize, ask, askSize });
    }
  }
  return book;
}

export function bookFromQuotes(quotes) {
  const book = new Map();
  for (const quote of quotes) book.set(keyOf(quote.strike, quote.type), { ...quote });
  return book;
}

export function quotesFromBook(book) {
  return [...book.values()];
}

export function bookQuote(book, strike, type) {
  return book.get(keyOf(strike, type)) ?? null;
}

function usesAsk(customerSide, ratio) {
  return (customerSide === "buy") === (ratio > 0);
}

export function packageQuote(book, legs, customerSide) {
  let price = 0;
  let size = Infinity;
  const legPrices = [];
  for (const leg of legs) {
    const quote = book.get(keyOf(leg.strike, leg.type));
    if (!quote) return null;
    const ask = usesAsk(customerSide, leg.ratio);
    const legPrice = ask ? quote.ask : quote.bid;
    const legSize = ask ? quote.askSize : quote.bidSize;
    if (legPrice === null || legPrice === undefined || !(legSize > 0)) return null;
    size = Math.min(size, Math.floor(legSize / Math.abs(leg.ratio)));
    price += leg.ratio * legPrice;
    legPrices.push(legPrice);
  }
  if (size <= 0) return null;
  return { price, size, legPrices };
}

function crosses(quote, side, limit) {
  if (!quote) return false;
  return side === "buy" ? quote.price <= limit + PRICE_EPS : quote.price >= limit - PRICE_EPS;
}

function atLeastAsGood(a, b, side) {
  return side === "buy" ? a.price <= b.price + PRICE_EPS : a.price >= b.price - PRICE_EPS;
}

function makeFill(order, counterparty, quote, qty) {
  return {
    orderId: order.id,
    step: order.step,
    label: order.label,
    kind: order.kind,
    customerSide: order.side,
    counterparty,
    qty,
    price: quote.price,
    legs: order.legs.map((leg, i) => ({ strike: leg.strike, type: leg.type, ratio: leg.ratio, price: quote.legPrices[i] })),
  };
}

export function matchOrder(order, playerBook, competitorBook) {
  requireOrder(order);
  const player = packageQuote(playerBook, order.legs, order.side);
  const competitor = packageQuote(competitorBook, order.legs, order.side);
  const candidates = [];
  if (crosses(player, order.side, order.limit)) candidates.push({ counterparty: "player", quote: player });
  if (crosses(competitor, order.side, order.limit)) candidates.push({ counterparty: "competitor", quote: competitor });
  if (candidates.length === 2 && !atLeastAsGood(player, competitor, order.side)) candidates.reverse();
  const fills = [];
  let remaining = order.size;
  for (const { counterparty, quote } of candidates) {
    const qty = Math.min(remaining, quote.size);
    if (qty <= 0) break;
    fills.push(makeFill(order, counterparty, quote, qty));
    remaining -= qty;
  }
  return fills;
}

export function consumeFill(book, fill) {
  const next = new Map(book);
  for (const leg of fill.legs) {
    const key = keyOf(leg.strike, leg.type);
    const quote = next.get(key);
    if (!quote) throw new Error(`consumeFill: no quote at ${key}`);
    const used = fill.qty * Math.abs(leg.ratio);
    const field = usesAsk(fill.customerSide, leg.ratio) ? "askSize" : "bidSize";
    if (quote[field] < used) throw new Error(`consumeFill: ${key} ${field} ${quote[field]} < ${used}`);
    next.set(key, { ...quote, [field]: quote[field] - used });
  }
  return next;
}
