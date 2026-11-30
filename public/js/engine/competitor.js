import { roundToTick } from "./pricing.js";
import { atmStrike } from "./strikes.js";
import { tYearsAt, trueQuote } from "./market.js";

function drawEpisodes(scenario, F, strikes, rng) {
  const { aggressiveEpisodes, episodeSteps, episodeStrikes } = scenario.competitor;
  const numSteps = scenario.time.numSteps;
  const episodes = [];
  for (let e = 0; e < aggressiveEpisodes; e++) {
    const length = rng.int(episodeSteps[0], episodeSteps[1]);
    const startStep = rng.int(1, numSteps - length + 1);
    const center = strikes.indexOf(atmStrike(strikes, F[startStep]));
    const lo = Math.max(0, center - Math.floor(episodeStrikes / 2));
    const hi = Math.min(strikes.length - 1, lo + episodeStrikes - 1);
    episodes.push({ startStep, endStep: startStep + length - 1, strikeLo: strikes[lo], strikeHi: strikes[hi] });
  }
  return episodes;
}

function isAggressive(episodes, step, K) {
  return episodes.some((e) => step >= e.startStep && step <= e.endStep && K >= e.strikeLo && K <= e.strikeHi);
}

function quote(K, type, theo, edge, size, optionTick) {
  const rawBid = roundToTick(theo - edge, optionTick, "down");
  const bid = rawBid > 0 ? rawBid : 0;
  const ask = roundToTick(theo + edge, optionTick, "up");
  return { strike: K, type, bid, bidSize: bid > 0 ? size : 0, ask, askSize: size };
}

export function buildCompetitorQuotes(scenario, F, trueVol, strikes, rng) {
  const { competitor, options, time } = scenario;
  const [deltaLo, deltaHi] = competitor.quoteDeltaBand;
  const episodes = drawEpisodes(scenario, F, strikes, rng);
  const quotes = new Map();
  for (let s = 0; s <= time.numSteps; s++) {
    const tYears = tYearsAt(scenario, s);
    const list = [];
    for (const K of strikes) {
      const call = trueQuote("call", F[s], K, tYears, time.rate, trueVol[s]);
      if (call.delta < deltaLo || call.delta > deltaHi) continue;
      const put = trueQuote("put", F[s], K, tYears, time.rate, trueVol[s]);
      const edge = isAggressive(episodes, s, K) ? competitor.aggressiveEdge : competitor.baseEdge;
      list.push(quote(K, "call", call.price, edge, competitor.size, options.optionTick));
      list.push(quote(K, "put", put.price, edge, competitor.size, options.optionTick));
    }
    quotes.set(s, list);
  }
  return quotes;
}
