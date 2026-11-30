export function createActionQueue() {
  let items = [];

  function push(action, step) {
    if (!action || typeof action.type !== "string") throw new Error("push: action must have a string type");
    if (!Number.isInteger(step) || step < 0) throw new Error(`push: step must be a whole number >= 0, got ${step}`);
    const queued = { step, type: action.type, payload: action.payload ?? {} };
    items.push(queued);
    return queued;
  }

  function pending() {
    return items.slice();
  }

  function drain() {
    const drained = items;
    items = [];
    return drained;
  }

  function clear() {
    items = [];
  }

  function size() {
    return items.length;
  }

  return { push, pending, drain, clear, size };
}
