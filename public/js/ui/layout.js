import { MAX_COLUMNS, defaultLayout, normalizeLayout, findTile, moveTile, resizeColumns, resizeTiles } from "./layoutmodel.js";
import { readStoredJson, writeStoredJson, LAYOUT_KEY } from "./storage.js";

const DRAG_START_PX = 4;
const EDGE_ZONE_PX = 28;
const INDICATOR_PX = 4;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function wrapTile(section) {
  const tile = el("div", "tile");
  tile.dataset.tile = section.dataset.tile;
  const bar = el("div", "tile-bar");
  bar.title = "Drag to move this panel";
  bar.append(el("span", "tile-grip", "⠿"), el("span", "tile-title", section.dataset.title ?? section.dataset.tile));
  section.classList.add("tile-body");
  tile.append(bar, section);
  return { tile, bar };
}

function placeBox(node, { left, top, width, height }) {
  Object.assign(node.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
}

export function createLayout(root, { onResize }) {
  const tileEls = new Map();
  const bars = new Map();
  for (const section of root.querySelectorAll("[data-tile]")) {
    const { tile, bar } = wrapTile(section);
    tileEls.set(section.dataset.tile, tile);
    bars.set(section.dataset.tile, bar);
  }

  let layout = normalizeLayout(readStoredJson(LAYOUT_KEY));
  let colEls = [];
  let frame = null;
  const indicator = el("div", "drop-indicator");
  const ghost = el("div", "drag-ghost");

  function notifyResize() {
    if (frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      onResize();
    });
  }

  function save() {
    writeStoredJson(LAYOUT_KEY, layout);
  }

  function applySizes() {
    layout.columns.forEach((column, c) => {
      colEls[c].style.flexGrow = String(column.widthFr);
      for (const tile of column.tiles) tileEls.get(tile.id).style.flexGrow = String(tile.heightFr);
    });
  }

  function startResize(event, axis, apply) {
    if (event.button !== 0) return;
    event.preventDefault();
    const splitter = event.currentTarget;
    splitter.setPointerCapture(event.pointerId);
    const start = layout;
    const startPos = axis === "x" ? event.clientX : event.clientY;
    const totalPx = apply.totalPx();
    document.body.classList.add(axis === "x" ? "layout-resizing-x" : "layout-resizing-y");
    const move = (e) => {
      const pos = axis === "x" ? e.clientX : e.clientY;
      layout = apply.resize(start, (pos - startPos) / totalPx);
      applySizes();
    };
    const end = () => {
      splitter.removeEventListener("pointermove", move);
      splitter.removeEventListener("pointerup", end);
      splitter.removeEventListener("pointercancel", end);
      document.body.classList.remove("layout-resizing-x", "layout-resizing-y");
      save();
    };
    splitter.addEventListener("pointermove", move);
    splitter.addEventListener("pointerup", end);
    splitter.addEventListener("pointercancel", end);
  }

  function columnSplitter(i) {
    const node = el("div", "splitter splitter-v");
    node.title = "Drag to resize the columns";
    node.addEventListener("pointerdown", (event) => startResize(event, "x", {
      totalPx: () => colEls.reduce((sum, col) => sum + col.getBoundingClientRect().width, 0),
      resize: (start, deltaFr) => resizeColumns(start, i, deltaFr),
    }));
    return node;
  }

  function tileSplitter(c, i) {
    const node = el("div", "splitter splitter-h");
    node.title = "Drag to resize these panels";
    node.addEventListener("pointerdown", (event) => startResize(event, "y", {
      totalPx: () => layout.columns[c].tiles.reduce((sum, tile) => sum + tileEls.get(tile.id).getBoundingClientRect().height, 0),
      resize: (start, deltaFr) => resizeTiles(start, c, i, deltaFr),
    }));
    return node;
  }

  function rebuild() {
    colEls = layout.columns.map((column, c) => {
      const col = el("div", "layout-col");
      column.tiles.forEach((tile, i) => {
        if (i > 0) col.append(tileSplitter(c, i - 1));
        col.append(tileEls.get(tile.id));
      });
      return col;
    });
    const children = [];
    colEls.forEach((col, c) => {
      if (c > 0) children.push(columnSplitter(c - 1));
      children.push(col);
    });
    root.replaceChildren(...children);
    applySizes();
    notifyResize();
  }

  function edgeTarget(id, x, rootRect) {
    const from = findTile(layout, id);
    const leavesEmpty = layout.columns[from.column].tiles.length === 1;
    if (layout.columns.length >= MAX_COLUMNS && !leavesEmpty) return null;
    const box = { top: rootRect.top, width: INDICATOR_PX, height: rootRect.height };
    if (x < rootRect.left + EDGE_ZONE_PX) return { target: { newColumnAt: 0 }, box: { ...box, left: rootRect.left } };
    if (x > rootRect.right - EDGE_ZONE_PX) return { target: { newColumnAt: layout.columns.length }, box: { ...box, left: rootRect.right - INDICATOR_PX } };
    return null;
  }

  function nearestColumn(x) {
    let best = 0;
    let bestDistance = Infinity;
    colEls.forEach((col, c) => {
      const rect = col.getBoundingClientRect();
      const distance = x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0;
      if (distance < bestDistance) {
        best = c;
        bestDistance = distance;
      }
    });
    return best;
  }

  function dropTarget(id, x, y) {
    const rootRect = root.getBoundingClientRect();
    const edge = edgeTarget(id, x, rootRect);
    if (edge) return edge;
    const column = nearestColumn(x);
    const colRect = colEls[column].getBoundingClientRect();
    const others = layout.columns[column].tiles.filter((tile) => tile.id !== id).map((tile) => tileEls.get(tile.id).getBoundingClientRect());
    const index = others.filter((rect) => rect.top + rect.height / 2 < y).length;
    const lineY = others.length === 0 ? colRect.top : index < others.length ? others[index].top - INDICATOR_PX : others[others.length - 1].bottom;
    return { target: { column, index }, box: { left: colRect.left, top: lineY, width: colRect.width, height: INDICATOR_PX } };
  }

  function startTileDrag(event, id) {
    if (event.button !== 0) return;
    const bar = event.currentTarget;
    const startX = event.clientX;
    const startY = event.clientY;
    let dragging = false;
    let drop = null;
    bar.setPointerCapture(event.pointerId);
    const move = (e) => {
      if (!dragging) {
        if (Math.hypot(e.clientX - startX, e.clientY - startY) < DRAG_START_PX) return;
        dragging = true;
        tileEls.get(id).classList.add("dragging");
        document.body.classList.add("layout-dragging");
        ghost.textContent = bar.textContent;
        document.body.append(indicator, ghost);
      }
      drop = dropTarget(id, e.clientX, e.clientY);
      placeBox(indicator, drop.box);
      Object.assign(ghost.style, { left: `${e.clientX + 12}px`, top: `${e.clientY + 8}px` });
    };
    const end = (e) => {
      bar.removeEventListener("pointermove", move);
      bar.removeEventListener("pointerup", end);
      bar.removeEventListener("pointercancel", end);
      if (!dragging) return;
      tileEls.get(id).classList.remove("dragging");
      document.body.classList.remove("layout-dragging");
      indicator.remove();
      ghost.remove();
      if (e.type !== "pointerup" || !drop) return;
      const next = moveTile(layout, id, drop.target);
      if (next === layout) return;
      layout = next;
      rebuild();
      save();
    };
    bar.addEventListener("pointermove", move);
    bar.addEventListener("pointerup", end);
    bar.addEventListener("pointercancel", end);
  }

  for (const [id, bar] of bars) bar.addEventListener("pointerdown", (event) => startTileDrag(event, id));

  const observer = new ResizeObserver(notifyResize);
  for (const tile of tileEls.values()) observer.observe(tile);

  rebuild();

  function reset() {
    layout = defaultLayout();
    rebuild();
    save();
  }

  return { reset };
}
