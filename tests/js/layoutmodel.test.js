import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TILE_IDS, MAX_COLUMNS, MIN_WIDTH_FR, MIN_HEIGHT_FR, DEFAULT_LAYOUT,
  defaultLayout, normalizeLayout, findTile, moveTile, resizeColumns, resizeTiles,
} from "../../public/js/ui/layoutmodel.js";

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`);
const ids = (layout) => layout.columns.map((column) => column.tiles.map((tile) => tile.id));
const sum = (values) => values.reduce((a, b) => a + b, 0);

function assertWellFormed(layout) {
  assert.ok(layout.columns.length >= 1 && layout.columns.length <= MAX_COLUMNS);
  assert.deepEqual(ids(layout).flat().sort(), [...TILE_IDS].sort());
  close(sum(layout.columns.map((c) => c.widthFr)), 1);
  for (const column of layout.columns) close(sum(column.tiles.map((t) => t.heightFr)), 1);
}

test("the default layout holds every tile once in three columns, with fractions summing to 1", () => {
  assertWellFormed(DEFAULT_LAYOUT);
  assert.deepEqual(ids(DEFAULT_LAYOUT), [
    ["smile", "risk", "controls"],
    ["board", "trades", "combos"],
    ["futures", "ticker", "history"],
  ]);
  const copy = defaultLayout();
  copy.columns[0].widthFr = 0.9;
  assert.equal(DEFAULT_LAYOUT.columns[0].widthFr, 0.3);
});

test("normalizeLayout falls back to the default on junk, partial or duplicated layouts", () => {
  for (const junk of [null, undefined, 42, "x", {}, { columns: [] }, { columns: "a" }]) {
    assert.deepEqual(normalizeLayout(junk), defaultLayout());
  }
  const missing = defaultLayout();
  missing.columns[2].tiles.pop();
  assert.deepEqual(normalizeLayout(missing), defaultLayout());
  const duplicated = defaultLayout();
  duplicated.columns[2].tiles[0].id = "board";
  assert.deepEqual(normalizeLayout(duplicated), defaultLayout());
  const unknown = defaultLayout();
  unknown.columns[0].tiles[0].id = "ticket";
  assert.deepEqual(normalizeLayout(unknown), defaultLayout());
  const badFr = defaultLayout();
  badFr.columns[1].widthFr = -1;
  assert.deepEqual(normalizeLayout(badFr), defaultLayout());
  const empty = defaultLayout();
  empty.columns.push({ widthFr: 0.2, tiles: [] });
  assert.deepEqual(normalizeLayout(empty), defaultLayout());
});

test("normalizeLayout keeps a valid layout and rescales its fractions to sum to 1", () => {
  const stored = defaultLayout();
  stored.columns.forEach((column) => { column.widthFr *= 3; });
  stored.columns[0].tiles.forEach((tile) => { tile.heightFr *= 2; });
  const normalized = normalizeLayout(JSON.parse(JSON.stringify(stored)));
  assertWellFormed(normalized);
  close(normalized.columns[0].widthFr, 0.3);
  close(normalized.columns[0].tiles[0].heightFr, 0.54);
});

test("moveTile moves a tile into another column at the given index", () => {
  const moved = moveTile(defaultLayout(), "futures", { column: 0, index: 1 });
  assertWellFormed(moved);
  assert.deepEqual(ids(moved), [
    ["smile", "futures", "risk", "controls"],
    ["board", "trades", "combos"],
    ["ticker", "history"],
  ]);
  close(moved.columns[0].tiles[1].heightFr, 0.25);
  assert.deepEqual(findTile(moved, "futures"), { column: 0, index: 1 });
});

test("moveTile reorders within a column using indexes that exclude the moving tile", () => {
  const moved = moveTile(defaultLayout(), "smile", { column: 0, index: 2 });
  assert.deepEqual(ids(moved)[0], ["risk", "controls", "smile"]);
  close(moved.columns[0].tiles[2].heightFr, 0.54);
  assert.deepEqual(ids(moveTile(defaultLayout(), "controls", { column: 0, index: 0 }))[0], ["controls", "smile", "risk"]);
});

test("moveTile to a grid edge makes a new column, up to MAX_COLUMNS", () => {
  const four = moveTile(defaultLayout(), "history", { newColumnAt: 3 });
  assertWellFormed(four);
  assert.deepEqual(ids(four)[3], ["history"]);
  close(four.columns[3].widthFr, 0.25);
  const left = moveTile(defaultLayout(), "board", { newColumnAt: 0 });
  assert.deepEqual(ids(left)[0], ["board"]);
  assert.equal(moveTile(four, "trades", { newColumnAt: 0 }), four);
});

test("moving the last tile out of a column drops the column, and that frees a slot for a new one", () => {
  const four = moveTile(defaultLayout(), "history", { newColumnAt: 4 });
  const back = moveTile(four, "history", { column: 2, index: 3 });
  assertWellFormed(back);
  assert.equal(back.columns.length, 3);
  const swapped = moveTile(four, "history", { newColumnAt: 0 });
  assertWellFormed(swapped);
  assert.equal(swapped.columns.length, 4);
  assert.deepEqual(ids(swapped)[0], ["history"]);
});

test("resizeColumns moves one boundary and clamps both sides at the minimum width", () => {
  const wider = resizeColumns(defaultLayout(), 0, 0.1);
  close(wider.columns[0].widthFr, 0.4);
  close(wider.columns[1].widthFr, 0.4);
  close(wider.columns[2].widthFr, 0.2);
  const clamped = resizeColumns(defaultLayout(), 1, 5);
  close(clamped.columns[2].widthFr, MIN_WIDTH_FR);
  close(clamped.columns[1].widthFr, 0.7 - MIN_WIDTH_FR);
  assertWellFormed(clamped);
  assert.throws(() => resizeColumns(defaultLayout(), 2, 0.1), /boundary/);
});

test("resizeTiles moves one boundary in a column and clamps at the minimum height", () => {
  const taller = resizeTiles(defaultLayout(), 1, 0, 0.1);
  close(taller.columns[1].tiles[0].heightFr, 0.45);
  close(taller.columns[1].tiles[1].heightFr, 0.3);
  close(taller.columns[1].tiles[2].heightFr, 0.25);
  const clamped = resizeTiles(defaultLayout(), 0, 0, -5);
  close(clamped.columns[0].tiles[0].heightFr, MIN_HEIGHT_FR);
  assertWellFormed(clamped);
  assert.throws(() => resizeTiles(defaultLayout(), 9, 0, 0.1), /column/);
});
