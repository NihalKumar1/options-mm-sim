import { test } from "node:test";
import assert from "node:assert/strict";
import { createActionQueue } from "../../public/js/engine/queue.js";

test("push stamps the step and keeps queue order; drain empties it", () => {
  const queue = createActionQueue();
  queue.push({ type: "bumpVol", payload: { field: "atm", deltaPts: 0.1 } }, 4);
  queue.push({ type: "pullAll" }, 5);
  assert.equal(queue.size(), 2);
  assert.deepEqual(queue.pending(), [
    { step: 4, type: "bumpVol", payload: { field: "atm", deltaPts: 0.1 } },
    { step: 5, type: "pullAll", payload: {} },
  ]);
  const drained = queue.drain();
  assert.deepEqual(drained.map((a) => a.type), ["bumpVol", "pullAll"]);
  assert.equal(queue.size(), 0);
  assert.deepEqual(queue.drain(), []);
});

test("pending returns a copy and clear empties the queue", () => {
  const queue = createActionQueue();
  queue.push({ type: "requote" }, 0);
  queue.pending().pop();
  assert.equal(queue.size(), 1);
  queue.clear();
  assert.equal(queue.size(), 0);
});

test("push rejects malformed actions and steps", () => {
  const queue = createActionQueue();
  assert.throws(() => queue.push({}, 0));
  assert.throws(() => queue.push({ type: "pullAll" }, -1));
  assert.throws(() => queue.push({ type: "pullAll" }, 1.5));
});
