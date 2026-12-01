import { readStoredJson, writeStoredJson, CLICK_SIZES_KEY } from "./storage.js";

export const DEFAULT_CLICK_SIZES = Object.freeze({ left: 10, right: 1 });

const BUTTONS = [
  { key: "left", label: "L-click", title: "Contracts per left click on a tradable bid or ask (board competitor cells and combos)" },
  { key: "right", label: "R-click", title: "Contracts per right click on a tradable bid or ask (board competitor cells and combos)" },
];

function parseSize(value) {
  const n = typeof value === "string" ? Number(value) : value;
  return Number.isInteger(n) && n > 0 ? n : null;
}

function loadSizes() {
  const stored = readStoredJson(CLICK_SIZES_KEY);
  return {
    left: parseSize(stored?.left) ?? DEFAULT_CLICK_SIZES.left,
    right: parseSize(stored?.right) ?? DEFAULT_CLICK_SIZES.right,
  };
}

export function createClickSizes() {
  const sizes = loadSizes();
  const root = document.createElement("span");
  root.className = "click-sizes";
  for (const { key, label, title } of BUTTONS) {
    const wrap = document.createElement("label");
    wrap.className = "click-size";
    wrap.title = title;
    const input = document.createElement("input");
    Object.assign(input, { type: "number", min: "1", step: "1", value: String(sizes[key]), className: "click-size-input mono" });
    input.setAttribute("aria-label", title);
    input.addEventListener("change", () => {
      const parsed = input.value.trim() === "" ? null : parseSize(input.value);
      if (parsed !== null) sizes[key] = parsed;
      input.value = String(sizes[key]);
      writeStoredJson(CLICK_SIZES_KEY, sizes);
    });
    wrap.append(`${label} `, input);
    root.append(wrap);
  }
  return { element: root, sizeFor: (button) => sizes[button === "right" ? "right" : "left"] };
}
