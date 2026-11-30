import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { postScore, getLeaderboard, RETRY_DELAYS_MS } from "../../public/js/api.js";

const realFetch = globalThis.fetch;
const realSetTimeout = globalThis.setTimeout;
let calls;
let waitsMs;

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function stubFetch(...outcomes) {
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    const outcome = outcomes[Math.min(calls.length - 1, outcomes.length - 1)];
    if (outcome instanceof Error) throw outcome;
    return outcome();
  };
}

beforeEach(() => {
  calls = [];
  waitsMs = [];
  globalThis.setTimeout = (fn, ms) => {
    waitsMs.push(ms);
    fn();
  };
});

afterEach(() => {
  globalThis.fetch = realFetch;
  globalThis.setTimeout = realSetTimeout;
});

test("retry delays add up to about a minute", () => {
  const totalMs = RETRY_DELAYS_MS.reduce((a, b) => a + b, 0);
  assert.ok(totalMs >= 55000 && totalMs <= 65000, `total ${totalMs} ms`);
});

test("getLeaderboard makes one request on success", async () => {
  stubFetch(() => jsonResponse(200, [{ rank: 1, name: "A" }]));
  assert.deepEqual(await getLeaderboard(42), [{ rank: 1, name: "A" }]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/leaderboard?seed=42");
  assert.deepEqual(waitsMs, []);
});

test("postScore sends JSON and returns the body", async () => {
  stubFetch(() => jsonResponse(200, { ok: true, rank: 3 }));
  const payload = { seed: 42, name: "A", score: 1, pnlTrue: 2, penalty: 1, engineVersion: 1 };
  assert.deepEqual(await postScore(payload), { ok: true, rank: 3 });
  assert.equal(calls[0].url, "/api/scores");
  assert.equal(calls[0].init.method, "POST");
  assert.deepEqual(JSON.parse(calls[0].init.body), payload);
});

for (const status of [502, 503, 504]) {
  test(`HTTP ${status} is retried with backoff`, async () => {
    let retries = 0;
    stubFetch(() => jsonResponse(status, {}), () => jsonResponse(status, {}), () => jsonResponse(200, []));
    assert.deepEqual(await getLeaderboard(1, { onRetry: () => retries++ }), []);
    assert.equal(calls.length, 3);
    assert.equal(retries, 2);
    assert.deepEqual(waitsMs, RETRY_DELAYS_MS.slice(0, 2));
  });
}

test("a network error is retried", async () => {
  stubFetch(new TypeError("Failed to fetch"), () => jsonResponse(200, { ok: true, rank: 1 }));
  assert.deepEqual(await postScore({}), { ok: true, rank: 1 });
  assert.equal(calls.length, 2);
});

test("gives up after the last retry", async () => {
  stubFetch(new TypeError("Failed to fetch"));
  await assert.rejects(getLeaderboard(1), /Couldn't reach the server/);
  assert.equal(calls.length, RETRY_DELAYS_MS.length + 1);
  assert.deepEqual(waitsMs, RETRY_DELAYS_MS);
});

test("a 400 is not retried and throws the server's message", async () => {
  stubFetch(() => jsonResponse(400, { ok: false, error: "Name can't be empty." }));
  await assert.rejects(postScore({}), { message: "Name can't be empty." });
  assert.equal(calls.length, 1);
});

test("a 500 is not retried", async () => {
  stubFetch(() => new Response("oops", { status: 500 }));
  await assert.rejects(getLeaderboard(1), /HTTP 500/);
  assert.equal(calls.length, 1);
});
