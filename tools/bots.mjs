import { generateScenario } from "../public/js/engine/scenario.js";
import { buildTape } from "../public/js/engine/tape.js";
import { initState, step, isFinished } from "../public/js/engine/engine.js";
import { finalScore } from "../public/js/engine/scoring.js";
import { black76 } from "../public/js/engine/pricing.js";
import { NODE_COUNT, nodeLogMoneyness, nodeVolDecimalAt } from "../public/js/engine/nodecurve.js";

export const BOT_KINDS = ["doNothing", "sensible", "wrongVol"];

export const SENSIBLE = {
  signalDecay: 0.8,
  levelThresholdVegaPts: 3,
  nodeThresholdVegaPts: 6,
  shrinkAfterBump: 0.2,
  maxTicksPerStep: 10,
  hedgeFractionOfLimit: 0.8,
  futuresLot: 10,
  wrongAtmPts: 3,
};

const bumpVol = (node, deltaPts) => ({ type: "bumpVol", payload: { node, deltaPts } });

export function shiftAllNodes(deltaPts) {
  return Array.from({ length: NODE_COUNT }, (_, node) => bumpVol(node, deltaPts));
}

function legVegaPerVolPt(state, leg) {
  const r = state.scenario.time.rate;
  const volDecimal = nodeVolDecimalAt(state.player.nodeVolPts, leg.strike, state.F, state.tYears);
  return black76(leg.type, state.F, leg.strike, state.tYears, r, volDecimal).vegaPerVolPt;
}

export function nodeWeights(xs, x) {
  const weights = new Array(xs.length).fill(0);
  if (x <= xs[0]) weights[0] = 1;
  else if (x >= xs[xs.length - 1]) weights[xs.length - 1] = 1;
  else {
    let k = 0;
    while (x > xs[k + 1]) k++;
    const t = (x - xs[k]) / (xs[k + 1] - xs[k]);
    weights[k] = 1 - t;
    weights[k + 1] = t;
  }
  return weights;
}

function customerFlowSignal(state, events) {
  const signal = new Array(NODE_COUNT).fill(0);
  const xs = nodeLogMoneyness(state.player.nodeVolPts, state.tYears);
  for (const event of events) {
    if (event.type !== "fill" || event.source !== "customer") continue;
    const customerSign = event.playerSide === "sell" ? 1 : -1;
    for (const leg of event.legs) {
      if (leg.type === "future") continue;
      const vegaPts = customerSign * Math.sign(leg.ratio) * event.qty * Math.abs(leg.ratio) * legVegaPerVolPt(state, leg);
      nodeWeights(xs, Math.log(leg.strike / state.F)).forEach((w, i) => {
        signal[i] += w * vegaPts;
      });
    }
  }
  return signal;
}

function hedgeActions(state) {
  const limit = state.scenario.risk.deltaLimit * SENSIBLE.hedgeFractionOfLimit;
  const delta = state.greeks.deltaContracts;
  const qty = Math.round(Math.abs(delta) / SENSIBLE.futuresLot) * SENSIBLE.futuresLot;
  if (Math.abs(delta) <= limit || qty === 0) return [];
  return [{ type: "tradeFutures", payload: { side: delta > 0 ? "sell" : "buy", qty } }];
}

function ticksFor(signal, threshold) {
  const n = Math.min(SENSIBLE.maxTicksPerStep, Math.floor(Math.abs(signal) / threshold));
  return Math.sign(signal) * n;
}

function doNothingBot() {
  return { actions: () => [], observe: () => {} };
}

function sensibleBot() {
  let levelSignal = 0;
  const signals = new Array(NODE_COUNT).fill(0);
  return {
    actions(state) {
      const tickPts = state.scenario.volTickPts;
      const out = [];
      const levelTicks = ticksFor(levelSignal, SENSIBLE.levelThresholdVegaPts);
      if (levelTicks !== 0) {
        out.push(...shiftAllNodes(levelTicks * tickPts));
        levelSignal *= SENSIBLE.shrinkAfterBump;
      }
      signals.forEach((signal, node) => {
        const ticks = ticksFor(signal, SENSIBLE.nodeThresholdVegaPts);
        if (ticks === 0) return;
        out.push(bumpVol(node, ticks * tickPts));
        signals[node] *= SENSIBLE.shrinkAfterBump;
      });
      return [...out, ...hedgeActions(state)];
    },
    observe(state, events) {
      const flow = customerFlowSignal(state, events);
      levelSignal = levelSignal * SENSIBLE.signalDecay + flow.reduce((a, b) => a + b, 0);
      flow.forEach((signal, node) => {
        signals[node] = signals[node] * SENSIBLE.signalDecay + signal;
      });
    },
  };
}

function wrongVolBot(seed) {
  const wrongAtmPts = (seed % 2 === 1 ? 1 : -1) * SENSIBLE.wrongAtmPts;
  return {
    actions(state) {
      const opening = state.step === 0 ? shiftAllNodes(wrongAtmPts) : [];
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
      if (event.source === "futures") hedges += 1;
    }
    state = result.state;
    bot.observe(state, result.events);
  }
  return { seed, templateId: scenario.templateId, bot: kind, customerFills, hedges, ...finalScore(state, tape, scenario) };
}
