import { parseSeed, SEED_MIN, SEED_MAX } from "./engine/seed.js";
import { getLeaderboard } from "./api.js";
import { formatDollars } from "./ui/format.js";
import { playUrl, leaderboardUrl } from "./ui/seedpick.js";
import { readStored, LAST_NAME_KEY, LAST_SEED_KEY } from "./ui/storage.js";

const select = document.getElementById("lb-seed");
const refreshButton = document.getElementById("lb-refresh");
const playLink = document.getElementById("lb-play");
const status = document.getElementById("lb-status");
const table = document.getElementById("lb-table");
const tbody = document.getElementById("lb-rows");

const RETRY_MESSAGE = "Couldn't reach the server, retrying…";

let seed = null;
let requestId = 0;

function trySeed(value) {
  try {
    return parseSeed(value);
  } catch {
    return null;
  }
}

function nameKey(name) {
  return name.trim().toLowerCase();
}

const myNameKey = nameKey(readStored(LAST_NAME_KEY) ?? "");

function setStatus(text, kind = "") {
  status.className = `lb-status ${kind}`.trim();
  status.textContent = text;
}

function cell(text, className = "") {
  const td = document.createElement("td");
  if (className) td.className = className;
  td.textContent = text;
  return td;
}

function moneyCell(dollars) {
  return cell(formatDollars(dollars), dollars < 0 ? "neg" : "");
}

function formatDate(iso) {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function buildRow(entry) {
  const tr = document.createElement("tr");
  if (myNameKey && nameKey(entry.name) === myNameKey) tr.className = "lb-me";
  tr.append(
    cell(String(entry.rank)),
    cell(entry.name, "lb-name"),
    moneyCell(entry.score),
    moneyCell(entry.pnlTrue),
    cell(formatDollars(-entry.penalty), entry.penalty > 0 ? "neg" : ""),
    cell(formatDate(entry.createdAt), "lb-date"),
  );
  return tr;
}

function render(entries) {
  tbody.replaceChildren(...entries.map(buildRow));
  table.hidden = entries.length === 0;
  setStatus(entries.length === 0 ? `No scores yet for seed ${seed}.` : "");
}

async function load() {
  if (seed === null) return;
  const id = ++requestId;
  refreshButton.disabled = true;
  setStatus("Loading…");
  try {
    const entries = await getLeaderboard(seed, {
      onRetry: () => id === requestId && setStatus(RETRY_MESSAGE, "warn"),
    });
    if (id === requestId) render(entries);
  } catch (error) {
    if (id !== requestId) return;
    table.hidden = true;
    setStatus(error.message, "error");
  } finally {
    if (id === requestId) refreshButton.disabled = false;
  }
}

function showSeed() {
  playLink.hidden = seed === null;
  if (seed === null) return;
  playLink.href = playUrl(seed);
  playLink.textContent = `Play seed ${seed}`;
  document.title = `Leaderboard · Seed ${seed} · PSU Quants Options MM`;
}

function buildPicker() {
  const placeholder = new Option("Pick a seed", "");
  placeholder.disabled = true;
  select.append(placeholder);
  for (let n = SEED_MIN; n <= SEED_MAX; n += 1) select.append(new Option(String(n), String(n)));
  select.value = seed === null ? "" : String(seed);
}

select.addEventListener("change", () => {
  seed = trySeed(select.value);
  if (seed === null) return;
  window.history.replaceState(null, "", leaderboardUrl(seed));
  table.hidden = true;
  showSeed();
  load();
});

refreshButton.addEventListener("click", load);

const params = new URLSearchParams(window.location.search);
seed = trySeed(params.get("seed")) ?? trySeed(readStored(LAST_SEED_KEY));
buildPicker();
showSeed();
if (seed === null) {
  refreshButton.disabled = true;
  setStatus("Pick a seed to see its leaderboard.");
} else {
  load();
}
