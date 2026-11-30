import { tYearsFromDays } from "./pricing.js";
import { buildStrikes } from "./strikes.js";
import { initPlayerState, applyAction } from "./state.js";
import { daysToExpiryAt } from "./market.js";
import { stableHash } from "./hash.js";

function clockAt(scenario, tape, step) {
  const daysToExpiry = daysToExpiryAt(scenario, step);
  return { step, F: tape.F[step], daysToExpiry, tYears: tYearsFromDays(daysToExpiry) };
}

export function initState(scenario, tape) {
  const numSteps = scenario?.time?.numSteps;
  if (!Array.isArray(tape?.F) || tape.F.length !== numSteps + 1) {
    throw new Error(`initState: tape.F must have numSteps + 1 = ${numSteps + 1} entries`);
  }
  return {
    scenario,
    tape,
    strikes: buildStrikes(scenario),
    ...clockAt(scenario, tape, 0),
    player: initPlayerState(scenario),
  };
}

export function applyPlayerActions(player, actions, optionTick) {
  return actions.reduce((current, action) => applyAction(current, action, optionTick), player);
}

function applyActions(state, actions) {
  return { ...state, player: applyPlayerActions(state.player, actions, state.scenario.options.optionTick) };
}

function advanceClock(state) {
  return { ...state, ...clockAt(state.scenario, state.tape, state.step + 1) };
}

function collectOrders(state) {
  return { type: "ordersArrived", step: state.step, orders: state.tape.orders.get(state.step) ?? [] };
}

export function isFinished(state) {
  return state.step >= state.scenario.time.numSteps;
}

export function step(state, actions = []) {
  if (isFinished(state)) throw new Error(`step: the game is over (step ${state.step} of ${state.scenario.time.numSteps})`);
  if (!Array.isArray(actions)) throw new Error("step: actions must be an array");
  const next = advanceClock(applyActions(state, actions));
  const events = [collectOrders(next)];
  return { state: next, events };
}

export function stateHash(state) {
  return stableHash({ step: state.step, F: state.F, daysToExpiry: state.daysToExpiry, player: state.player });
}
