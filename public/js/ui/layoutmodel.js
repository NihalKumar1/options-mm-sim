export const TILE_IDS = ["smile", "risk", "controls", "board", "combos", "futures", "trades", "ticker", "history"];
export const MAX_COLUMNS = 4;
export const MIN_WIDTH_FR = 0.1;
export const MIN_HEIGHT_FR = 0.06;

export const DEFAULT_LAYOUT = Object.freeze({
  columns: [
    { widthFr: 0.3, tiles: [{ id: "smile", heightFr: 0.54 }, { id: "risk", heightFr: 0.29 }, { id: "controls", heightFr: 0.17 }] },
    { widthFr: 0.5, tiles: [{ id: "board", heightFr: 0.62 }, { id: "combos", heightFr: 0.38 }] },
    { widthFr: 0.2, tiles: [{ id: "futures", heightFr: 0.28 }, { id: "trades", heightFr: 0.24 }, { id: "ticker", heightFr: 0.24 }, { id: "history", heightFr: 0.24 }] },
  ],
});

function clone(layout) {
  return { columns: layout.columns.map((column) => ({ widthFr: column.widthFr, tiles: column.tiles.map((tile) => ({ ...tile })) })) };
}

function scaleToOne(items, key) {
  const total = items.reduce((sum, item) => sum + item[key], 0);
  for (const item of items) item[key] /= total;
}

function tidy(layout) {
  layout.columns = layout.columns.filter((column) => column.tiles.length > 0);
  scaleToOne(layout.columns, "widthFr");
  for (const column of layout.columns) scaleToOne(column.tiles, "heightFr");
  return layout;
}

export function defaultLayout() {
  return clone(DEFAULT_LAYOUT);
}

const isPositive = (x) => typeof x === "number" && Number.isFinite(x) && x > 0;

export function normalizeLayout(stored) {
  const columns = stored?.columns;
  if (!Array.isArray(columns) || columns.length < 1 || columns.length > MAX_COLUMNS) return defaultLayout();
  const seen = new Set();
  for (const column of columns) {
    if (!isPositive(column?.widthFr) || !Array.isArray(column.tiles) || column.tiles.length === 0) return defaultLayout();
    for (const tile of column.tiles) {
      if (!TILE_IDS.includes(tile?.id) || seen.has(tile.id) || !isPositive(tile.heightFr)) return defaultLayout();
      seen.add(tile.id);
    }
  }
  if (seen.size !== TILE_IDS.length) return defaultLayout();
  return tidy(clone({ columns }));
}

export function findTile(layout, id) {
  for (let column = 0; column < layout.columns.length; column++) {
    const index = layout.columns[column].tiles.findIndex((tile) => tile.id === id);
    if (index >= 0) return { column, index };
  }
  return null;
}

function insertTile(tiles, tile, index) {
  const share = 1 / (tiles.length + 1);
  for (const other of tiles) other.heightFr *= 1 - share;
  tiles.splice(Math.max(0, Math.min(index, tiles.length)), 0, { id: tile.id, heightFr: share });
}

export function moveTile(layout, id, target) {
  const from = findTile(layout, id);
  if (!from) throw new Error(`moveTile: unknown tile ${id}`);
  const next = clone(layout);
  const sourceTiles = next.columns[from.column].tiles;
  const leavesEmpty = sourceTiles.length === 1;
  if (target.newColumnAt !== undefined) {
    if (next.columns.length + 1 - (leavesEmpty ? 1 : 0) > MAX_COLUMNS) return layout;
    const [tile] = sourceTiles.splice(from.index, 1);
    const at = Math.max(0, Math.min(target.newColumnAt, next.columns.length));
    const share = 1 / (next.columns.length + 1);
    for (const column of next.columns) column.widthFr *= 1 - share;
    next.columns.splice(at, 0, { widthFr: share, tiles: [{ id: tile.id, heightFr: 1 }] });
    return tidy(next);
  }
  const destination = next.columns[target.column];
  if (!destination) throw new Error(`moveTile: no column ${target.column}`);
  const [tile] = sourceTiles.splice(from.index, 1);
  if (destination.tiles === sourceTiles) {
    sourceTiles.splice(Math.max(0, Math.min(target.index, sourceTiles.length)), 0, tile);
  } else {
    insertTile(destination.tiles, tile, target.index);
  }
  return tidy(next);
}

function shiftBoundary(items, i, key, deltaFr, minFr) {
  const a = items[i];
  const b = items[i + 1];
  if (!a || !b) throw new Error(`no boundary after item ${i}`);
  const pair = a[key] + b[key];
  const lo = Math.min(minFr, pair / 2);
  const nextA = Math.max(lo, Math.min(pair - lo, a[key] + deltaFr));
  a[key] = nextA;
  b[key] = pair - nextA;
}

export function resizeColumns(layout, i, deltaFr) {
  const next = clone(layout);
  shiftBoundary(next.columns, i, "widthFr", deltaFr, MIN_WIDTH_FR);
  return next;
}

export function resizeTiles(layout, column, i, deltaFr) {
  const next = clone(layout);
  if (!next.columns[column]) throw new Error(`resizeTiles: no column ${column}`);
  shiftBoundary(next.columns[column].tiles, i, "heightFr", deltaFr, MIN_HEIGHT_FR);
  return next;
}
