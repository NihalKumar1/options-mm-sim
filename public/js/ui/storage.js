export const LAST_NAME_KEY = "optmm.lastName";
export const LAST_SEED_KEY = "optmm.lastSeed";
export const LAYOUT_KEY = "optmm.layout.v2";
export const CLICK_SIZES_KEY = "optmm.clickSizes";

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

export function readStoredJson(key) {
  const text = readStored(key);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function writeStoredJson(key, value) {
  writeStored(key, JSON.stringify(value));
}
