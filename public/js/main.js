import { parseSeed } from "./engine/seed.js";
import { generateScenario } from "./engine/scenario.js";
import { buildTape } from "./engine/tape.js";
import { randomSeed, playUrl } from "./ui/seedpick.js";
import { createGame } from "./ui/game.js";
import { writeStored, LAST_SEED_KEY } from "./ui/storage.js";
import { isDebugRequested } from "./ui/debug.js";

const SCENARIOS_URL = "/scenarios/";

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${url} (HTTP ${response.status})`);
  return response.json();
}

async function loadTemplates() {
  const ids = await fetchJson(`${SCENARIOS_URL}index.json`);
  return Promise.all(ids.map((id) => fetchJson(`${SCENARIOS_URL}templates/${id}.json`)));
}

function seedFromUrl() {
  const params = new URLSearchParams(window.location.search);
  if (!params.has("seed")) {
    const seed = randomSeed();
    params.set("seed", String(seed));
    window.history.replaceState(null, "", `${window.location.pathname}?${params}`);
    return { seed };
  }
  try {
    return { seed: parseSeed(params.get("seed")) };
  } catch (error) {
    return { error: error.message };
  }
}

function showSeedError(message) {
  const panel = document.getElementById("seed-error");
  document.getElementById("seed-error-message").textContent = message;
  document.getElementById("seed-error-random").addEventListener("click", () => {
    window.location.href = playUrl(randomSeed());
  });
  panel.hidden = false;
  document.getElementById("game").hidden = true;
}

function showLoadError(error) {
  const banner = document.getElementById("load-error");
  banner.textContent = error.message;
  banner.hidden = false;
}

async function boot() {
  const { seed, error } = seedFromUrl();
  if (error) {
    showSeedError(error);
    return;
  }
  writeStored(LAST_SEED_KEY, seed);
  document.title = `Seed ${seed} · PSU Quants Options MM`;
  const templates = await loadTemplates();
  const scenario = generateScenario(seed, templates);
  const tape = buildTape(scenario, seed);
  createGame({
    seed,
    scenario,
    tape,
    debug: isDebugRequested(window.location.search),
    elements: {
      hud: document.getElementById("hud"),
      board: document.getElementById("board"),
      riskPanel: document.getElementById("risk-panel"),
      controls: document.getElementById("controls"),
      volNodes: document.getElementById("vol-nodes"),
      volTick: document.getElementById("vol-tick"),
      volShift: document.getElementById("vol-shift"),
      volSkew: document.getElementById("vol-skew"),
      layout: document.getElementById("layout"),
      ticker: document.getElementById("ticker"),
      trades: document.getElementById("trades"),
      futures: document.getElementById("futures"),
      combos: document.getElementById("combos"),
      smile: document.getElementById("smile"),
      history: document.getElementById("history"),
      gameover: document.getElementById("gameover"),
      debug: document.getElementById("debug"),
    },
  });
}

document.getElementById("small-screen-continue").addEventListener("click", () => {
  document.body.classList.add("small-screen-ok");
});

boot().catch(showLoadError);
