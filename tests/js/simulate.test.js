import { test } from "node:test";
import assert from "node:assert/strict";
import { BOT_KINDS, createBot, prepareSeed, playGame } from "../../tools/bots.mjs";
import { evaluate } from "../../tools/simulate.mjs";
import { initState } from "../../public/js/engine/engine.js";
import { loadTemplates } from "./helpers.js";

const templates = loadTemplates();

test("every bot plays a seed to the end, the same way twice", () => {
  const prepared = prepareSeed(7, templates);
  for (const kind of BOT_KINDS) {
    const first = playGame(prepared, kind);
    assert.deepEqual(playGame(prepared, kind), first);
    assert.equal(first.seed, 7);
    assert.equal(first.bot, kind);
    assert.ok(Number.isFinite(first.score));
  }
});

test("the do-nothing bot never acts", () => {
  const prepared = prepareSeed(3, templates);
  const game = playGame(prepared, "doNothing");
  assert.equal(game.hedges, 0);
  assert.equal(game.futuresVolume, 0);
});

test("the wrong-vol bot moves ATM 3 points at step 0, up on odd seeds and down on even ones", () => {
  for (const seed of [3, 4]) {
    const { scenario, tape } = prepareSeed(seed, templates);
    const actions = createBot("wrongVol", seed).actions(initState(scenario, tape));
    assert.deepEqual(actions[0], { type: "bumpVol", payload: { field: "atm", deltaPts: seed % 2 === 1 ? 3 : -3 } });
  }
});

test("the sensible bot trades with customers and hedges", () => {
  const game = playGame(prepareSeed(11, templates), "sensible");
  assert.ok(game.hedges > 0);
  assert.ok(game.customerFills > 0);
});

test("unknown bots are rejected", () => {
  assert.throws(() => createBot("oracle", 1), /unknown bot oracle/);
});

test("evaluate counts templates, wins and checks from a small run", () => {
  const ids = templates.map((t) => t.id);
  const games = [1, 2].flatMap((seed) => {
    const prepared = prepareSeed(seed, templates);
    return BOT_KINDS.map((kind) => playGame(prepared, kind));
  });
  const report = evaluate({ templateIds: ids, games });
  assert.equal(Object.values(report.counts).reduce((a, b) => a + b, 0), 2);
  assert.ok(report.winsVsDoNothing >= 0 && report.winsVsDoNothing <= 2);
  assert.equal(report.checks.length, 6);
  assert.equal(typeof report.pass, "boolean");
});
