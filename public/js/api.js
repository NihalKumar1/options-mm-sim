export const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000, 15000, 15000, 15000];
const RETRY_STATUSES = new Set([502, 503, 504]);

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function errorMessage(response) {
  const fallback = `The server returned an error (HTTP ${response.status}).`;
  try {
    const body = await response.json();
    return typeof body?.error === "string" ? body.error : fallback;
  } catch {
    return fallback;
  }
}

async function fetchOrNull(url, init) {
  try {
    return await fetch(url, init);
  } catch {
    return null;
  }
}

async function requestJson(url, init, { onRetry } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    const response = await fetchOrNull(url, init);
    const unreachable = response === null || RETRY_STATUSES.has(response.status);
    if (unreachable && attempt < RETRY_DELAYS_MS.length) {
      onRetry?.();
      await wait(RETRY_DELAYS_MS[attempt]);
      continue;
    }
    if (response === null) throw new Error("Couldn't reach the server. Try again in a minute.");
    if (!response.ok) throw new Error(await errorMessage(response));
    return response.json();
  }
}

export function postScore(payload, options) {
  return requestJson(
    "/api/scores",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) },
    options,
  );
}

export function getLeaderboard(seed, options) {
  const params = new URLSearchParams({ seed: String(seed) });
  return requestJson(`/api/leaderboard?${params}`, { cache: "no-store" }, options);
}
