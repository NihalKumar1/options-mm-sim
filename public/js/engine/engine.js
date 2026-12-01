import { tYearsFromDays } from "./pricing.js";
import { buildStrikes } from "./strikes.js";
import { initPlayerState, applyAction, isTradeAction, quoteBoard } from "./state.js";
import { daysToExpiryAt } from "./market.js";
import { stableHash } from "./hash.js";
import { emptyPositions, zeroGreeks, aggregateGreeks, marksFromBoard, pnl } from "./positions.js";
import { applyTradeAction, matchOrders } from "./trading.js";
import { emptyBreaches, updateBreaches, emptyTally, tallyFills } from "./scoring.js";

function clockAt(scenario, tape, step) {
  const daysToExpiry = daysToExpiryAt(scenario, step);
  return { step, F: tape.F[step], daysToExpiry, tYears: tYearsFromDays(daysToExpiry) };
}

function competitorQuotesAt(tape, step) {
  return tape.competitorQuotes.get(step) ?? [];
}

export function initState(scenario, tape) {
  const numSteps = scenario?.time?.numSteps;
  if (!Array.isArray(tape?.F) || tape.F.length !== numSteps + 1) {
    throw new Error(`initState: tape.F must have numSteps + 1 = ${numSteps + 1} entries`);
  }
  const clock = clockAt(scenario, tape, 0);
  return {
    scenario,
    tape,
    strikes: buildStrikes(scenario),
    ...clock,
    player: initPlayerState(scenario, clock.tYears),
    positions: emptyPositions(),
    competitorQuotes: competitorQuotesAt(tape, 0),
    comboUsed: {},
    greeks: zeroGreeks(),
    pnlDollars: 0,
    breaches: emptyBreaches(),
    tally: emptyTally(),
    gameOver: false,
  };
}

export function applyPlayerActions(player, actions, optionTick) {
  return actions.reduce((current, action) => applyAction(current, action, optionTick), player);
}

function applyActions(state, actions, eventStep) {
  const optionTick = state.scenario.options.optionTick;
  let ctx = state;
  const events = [];
  for (const action of actions) {
    const player = applyAction(ctx.player, action, optionTick);
    if (!isTradeAction(action.type)) {
      ctx = { ...ctx, player };
      continue;
    }
    const result = applyTradeAction(ctx, action, eventStep);
    ctx = result.ctx;
    events.push(...result.events);
  }
  return { state: ctx, events };
}

function advanceClock(state) {
  const step = state.step + 1;
  return { ...state, ...clockAt(state.scenario, state.tape, step), competitorQuotes: competitorQuotesAt(state.tape, step) };
}

export function boardRows(state, player = state.player) {
  const { time, options } = state.scenario;
  return quoteBoard(player, state.F, state.tYears, time.rate, state.strikes, options.optionTick);
}

export function isFinished(state) {
  return state.step >= state.scenario.time.numSteps;
}

export function step(state, actions = []) {
  if (isFinished(state)) throw new Error(`step: the game is over (step ${state.step} of ${state.scenario.time.numSteps})`);
  if (!Array.isArray(actions)) throw new Error("step: actions must be an array");
  const eventStep = state.step + 1;
  const acted = applyActions(state, actions, eventStep);
  const advanced = advanceClock(acted.state);
  const rows = boardRows(advanced);
  const orders = advanced.tape.orders.get(advanced.step) ?? [];
  const matched = matchOrders(advanced, rows, orders, eventStep);
  const multiplier = advanced.scenario.options.multiplier;
  const greeks = aggregateGreeks(matched.positions, rows, advanced.F, multiplier);
  const events = [...acted.events, ...matched.events];
  const next = {
    ...advanced,
    positions: matched.positions,
    competitorQuotes: matched.competitorQuotes,
    greeks,
    pnlDollars: pnl(matched.positions, marksFromBoard(rows, advanced.F), multiplier),
    breaches: updateBreaches(advanced.breaches, greeks, advanced.scenario.risk),
    tally: tallyFills(advanced.tally, events),
    gameOver: isFinished(advanced),
  };
  return { state: next, events };
}

export function stateHash(state) {
  return stableHash({
    step: state.step,
    F: state.F,
    daysToExpiry: state.daysToExpiry,
    player: state.player,
    positions: state.positions,
    competitorQuotes: state.competitorQuotes,
    comboUsed: state.comboUsed,
    breaches: state.breaches,
    tally: state.tally,
  });
}
