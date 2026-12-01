import { generateScenario } from "../public/js/engine/scenario.js";
import { buildTape } from "../public/js/engine/tape.js";
import { initState, step, isFinished } from "../public/js/engine/engine.js";
import { finalScore } from "../public/js/engine/scoring.js";
import { black76 } from "../public/js/engine/pricing.js";
import { volDecimalAt } from "../public/js/engine/volcurve.js";

export const BOT_KINDS = ["doNothing", "sensible", "wrongVol"];

export const SENSIBLE = {
  signalDecay: 0.8,
  atmThresholdVegaPts: 2,
  skewThresholdVegaPts: 6,
  shrinkAfterBump: 0.2,
  maxTicksPerStep: 10,
  hedgeFractionOfLimit: 0.8,
  wrongAtmPts: 3,
};

const bumpVol = (field, deltaPts) => ({ type: "bumpVol", payload: { field, deltaPts } });

function legVegaPerVolPt(state, leg) {
  const r = state.scenario.time.rate;
  const volDecimal = volDecimalAt(state.player.volParams, leg.strike, state.F);
  return black76(leg.type, state.F, leg.strike, state.tYears, r, volDecimal).vegaPerVolPt;
}

function customerFlowSignal(state, events) {
  let atm = 0;
  let skew = 0;
  for (const event of events) {
    if (event.type !== "fill" || event.source !== "customer") continue;
    const customerSign = event.playerSide === "sell" ? 1 : -1;
    for (const leg of event.legs) {
      if (leg.type === "future") continue;
      const vegaPts = customerSign * Math.sign(leg.ratio) * event.qty * Math.abs(leg.ratio) * legVegaPerVolPt(state, leg);
      const moneyness = Math.log(leg.strike / state.F) / 0.1;
      atm += vegaPts;
      skew += vegaPts * moneyness;
    }
  }
  return { atm, skew };
}

function hedgeActions(state) {
  const limit = state.scenario.risk.deltaLimit * SENSIBLE.hedgeFractionOfLimit;
  return Math.abs(state.greeks.deltaContracts) > limit ? [{ type: "flattenDelta" }] : [];
}

function ticksFor(signal, threshold) {
  const n = Math.min(SENSIBLE.maxTicksPerStep, Math.floor(Math.abs(signal) / threshold));
  return Math.sign(signal) * n;
}

function doNothingBot() {
  return { actions: () => [], observe: () => {} };
}

function sensibleBot() {
  let atmSignal = 0;
  let skewSignal = 0;
  return {
    actions(state) {
      const ticks = state.scenario.volTicks;
      const out = [];
      const atmTicks = ticksFor(atmSignal, SENSIBLE.atmThresholdVegaPts);
      if (atmTicks !== 0) {
        out.push(bumpVol("atm", atmTicks * ticks.atm));
        atmSignal *= SENSIBLE.shrinkAfterBump;
      }
      const skewTicks = ticksFor(skewSignal, SENSIBLE.skewThresholdVegaPts);
      if (skewTicks !== 0) {
        out.push(bumpVol("skew", skewTicks * ticks.skew));
        skewSignal *= SENSIBLE.shrinkAfterBump;
      }
      return [...out, ...hedgeActions(state)];
    },
    observe(state, events) {
      const signal = customerFlowSignal(state, events);
      atmSignal = atmSignal * SENSIBLE.signalDecay + signal.atm;
      skewSignal = skewSignal * SENSIBLE.signalDecay + signal.skew;
    },
  };
}

function wrongVolBot(seed) {
  const wrongAtmPts = (seed % 2 === 1 ? 1 : -1) * SENSIBLE.wrongAtmPts;
  return {
    actions(state) {
      const opening = state.step === 0 ? [bumpVol("atm", wrongAtmPts)] : [];
      return [...opening, ...hedgeActions(state)];
    },
    observe: () => {},
  };
}

export function createBot(kind, seed) {
  if (kind === "doNothing") return doNothingBot();
  if (kind === "sensible") return sensibleBot();
  if (kind === "wrongVol") return wrongVolBot(seed);
  throw new Error(`createBot: unknown bot ${kind}`);
}

export function prepareSeed(seed, templates) {
  const scenario = generateScenario(seed, templates);
  return { seed, scenario, tape: buildTape(scenario, seed) };
}

export function playGame({ seed, scenario, tape }, kind) {
  const bot = createBot(kind, seed);
  let state = initState(scenario, tape);
  let customerFills = 0;
  let hedges = 0;
  while (!isFinished(state)) {
    const result = step(state, bot.actions(state));
    for (const event of result.events) {
      if (event.type !== "fill") continue;
      if (event.source === "customer") customerFills += 1;
      if (event.source === "flattenDelta") hedges += 1;
    }
    state = result.state;
    bot.observe(state, result.events);
  }
  return { seed, templateId: scenario.templateId, bot: kind, customerFills, hedges, ...finalScore(state, tape, scenario) };
}
