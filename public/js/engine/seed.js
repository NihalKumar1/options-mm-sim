export const SEED_MIN = 1;
export const SEED_MAX = 100;

const DIGITS = /^\d+$/;

function reject(input) {
  const shown = typeof input === "string" ? `"${input}"` : String(input);
  return new Error(`Seed must be a whole number from ${SEED_MIN} to ${SEED_MAX}, got ${shown}`);
}

export function parseSeed(input) {
  let value;
  if (typeof input === "number") {
    value = input;
  } else if (typeof input === "string") {
    const text = input.trim();
    if (!DIGITS.test(text)) throw reject(input);
    value = Number(text);
  } else {
    throw reject(input);
  }
  if (!Number.isInteger(value) || value < SEED_MIN || value > SEED_MAX) throw reject(input);
  return value;
}
