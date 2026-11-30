const OPTION_BOOKS = { call: "calls", put: "puts" };

export function emptyPositions() {
  return { calls: {}, puts: {}, futures: 0, cash: 0 };
}

export function netByStrike(positions, K) {
  const calls = positions.calls[K] ?? 0;
  const puts = positions.puts[K] ?? 0;
  return { net: calls + puts, calls, puts };
}

export function zeroGreeks() {
  return {
    deltaContracts: 0,
    gammaContractsPerPt: 0,
    dollarGammaPerPct: 0,
    vegaDollarsPerVolPt: 0,
    slopeDollarsPerSkewPt: 0,
    thetaDollarsPerDay: 0,
  };
}

function sideSign(playerSide) {
  if (playerSide === "buy") return 1;
  if (playerSide === "sell") return -1;
  throw new Error(`applyFill: playerSide must be buy or sell, got ${playerSide}`);
}

function withAdded(book, strike, qty) {
  const next = { ...book };
  const total = (next[strike] ?? 0) + qty;
  if (total === 0) delete next[strike];
  else next[strike] = total;
  return next;
}

export function applyFill(positions, trade, multiplier) {
  const sign = sideSign(trade?.playerSide);
  if (!Number.isInteger(trade.qty) || trade.qty <= 0) throw new Error(`applyFill: qty must be a whole number > 0, got ${trade.qty}`);
  if (!Number.isFinite(multiplier) || multiplier <= 0) throw new Error(`applyFill: multiplier must be positive, got ${multiplier}`);
  const next = { ...positions };
  for (const leg of trade.legs) {
    if (!Number.isFinite(leg.price)) throw new Error(`applyFill: leg price must be finite, got ${leg.price}`);
    const qty = sign * trade.qty * leg.ratio;
    if (leg.type === "future") {
      next.futures += qty;
    } else {
      const book = OPTION_BOOKS[leg.type];
      if (!book) throw new Error(`applyFill: leg type must be call, put or future, got ${leg.type}`);
      next[book] = withAdded(next[book], leg.strike, qty);
    }
    next.cash -= qty * leg.price * multiplier;
  }
  return next;
}

function rowsByStrike(rows) {
  return new Map(rows.map((row) => [row.strike, row]));
}

function eachOption(positions, rows, visit) {
  const byStrike = rowsByStrike(rows);
  for (const [type, book] of Object.entries(OPTION_BOOKS)) {
    for (const [strike, qty] of Object.entries(positions[book])) {
      const row = byStrike.get(Number(strike));
      if (!row) throw new Error(`no board row for a ${type} position at strike ${strike}`);
      visit(qty, row[type]);
    }
  }
}

export function aggregateGreeks(positions, rows, F, multiplier) {
  let delta = positions.futures;
  let gamma = 0;
  let vega = 0;
  let slope = 0;
  let theta = 0;
  eachOption(positions, rows, (qty, quote) => {
    delta += qty * quote.delta;
    gamma += qty * quote.gamma;
    vega += qty * quote.vegaPerVolPt;
    slope += qty * quote.slopePerSkewPt;
    theta += qty * quote.thetaPerDay;
  });
  return {
    deltaContracts: delta,
    gammaContractsPerPt: gamma,
    dollarGammaPerPct: (gamma * F * F / 100) * multiplier,
    vegaDollarsPerVolPt: vega * multiplier,
    slopeDollarsPerSkewPt: slope * multiplier,
    thetaDollarsPerDay: theta * multiplier,
  };
}

export function marksFromBoard(rows, F) {
  const marks = { F, calls: {}, puts: {} };
  for (const row of rows) {
    marks.calls[row.strike] = row.call.theo;
    marks.puts[row.strike] = row.put.theo;
  }
  return marks;
}

export function pnl(positions, marks, multiplier) {
  let value = positions.cash + positions.futures * marks.F * multiplier;
  for (const book of Object.values(OPTION_BOOKS)) {
    for (const [strike, qty] of Object.entries(positions[book])) {
      const mark = marks[book][strike];
      if (!Number.isFinite(mark)) throw new Error(`pnl: no mark for ${book} at strike ${strike}`);
      value += qty * mark * multiplier;
    }
  }
  return value;
}
