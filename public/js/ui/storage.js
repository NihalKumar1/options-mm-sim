export const LAST_NAME_KEY = "optmm.lastName";
export const LAST_SEED_KEY = "optmm.lastSeed";

export function readStored(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStored(key, value) {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    return;
  }
}
