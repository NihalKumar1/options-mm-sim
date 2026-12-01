import { readFileSync } from "node:fs";

const scenariosDir = new URL("../../public/scenarios/", import.meta.url);

function readJson(relative) {
  return JSON.parse(readFileSync(new URL(relative, scenariosDir), "utf8"));
}

export function loadTemplates() {
  return readJson("index.json").map((id) => readJson(`templates/${id}.json`));
}

export function loadFixture() {
  return readJson("fixtures/board-test.json");
}

export function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export const bumpNode = (node, deltaPts) => ({ type: "bumpVol", payload: { node, deltaPts } });

export function shiftAll(deltaPts) {
  return [0, 1, 2, 3, 4, 5].map((node) => bumpNode(node, deltaPts));
}

export const ALL_SEEDS = Array.from({ length: 100 }, (_, i) => i + 1);
