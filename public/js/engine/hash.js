import { hashString } from "./prng.js";

function serialize(value) {
  if (value === null || value === undefined) return "null";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`stableHash: non-finite number ${value}`);
    return Object.is(value, -0) ? "0" : String(value);
  }
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (Array.isArray(value)) return `[${value.map(serialize).join(",")}]`;
  if (value instanceof Map) {
    const entries = [...value.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `M{${entries.map(([k, v]) => `${serialize(k)}:${serialize(v)}`).join(",")}}`;
  }
  if (typeof value === "object") {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${serialize(value[k])}`).join(",")}}`;
  }
  throw new Error(`stableHash: cannot serialize a ${typeof value}`);
}

export function stableHash(value) {
  return hashString(serialize(value));
}
