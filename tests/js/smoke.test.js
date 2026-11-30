import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const engineDir = fileURLToPath(new URL("../../public/js/engine/", import.meta.url));
const engineModules = readdirSync(engineDir).filter((name) => name.endsWith(".js")).sort();

test("engine directory contains modules", () => {
  assert.ok(engineModules.length > 0);
});

test("Node has no DOM globals", () => {
  assert.equal(typeof globalThis.window, "undefined");
  assert.equal(typeof globalThis.document, "undefined");
});

for (const name of engineModules) {
  test(`engine/${name} imports under Node`, async () => {
    await import(pathToFileURL(join(engineDir, name)).href);
  });
}

const BANNED = ["Math.random", "Date.now", "new Date", "performance.now"];

for (const name of engineModules) {
  test(`engine/${name} uses no time- or environment-dependent randomness`, () => {
    const source = readFileSync(join(engineDir, name), "utf8");
    for (const banned of BANNED) assert.ok(!source.includes(banned), `${name} contains ${banned}`);
  });
}
