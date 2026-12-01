const PAD = { left: 40, right: 12, top: 14, bottom: 26 };

function cssVar(name, fallback) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function withResolvedColors(items) {
  return items.map((item) => ({ ...item, color: item.color.startsWith("--") ? cssVar(item.color, "#4563f2") : item.color }));
}

function sizeCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, width, height };
}

function niceStep(range, targetTicks) {
  const raw = range / targetTicks;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalized = raw / magnitude;
  const nice = normalized < 1.5 ? 1 : normalized < 3 ? 2 : normalized < 7 ? 5 : 10;
  return nice * magnitude;
}

function drawLegend(ctx, entries, xStart, yPos) {
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  let xPos = xStart;
  for (const { label, color } of entries) {
    if (!label) continue;
    ctx.fillStyle = color;
    ctx.fillText(label, xPos, yPos);
    xPos += ctx.measureText(label).width + 14;
  }
}

function drawGridY(ctx, lo, hi, y, width, left, right, formatY) {
  const muted = cssVar("--steel", "#8a94a6");
  const line = cssVar("--line", "rgba(195,202,214,0.16)");
  const step = niceStep(hi - lo, 4);
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
    ctx.strokeStyle = line;
    ctx.beginPath();
    ctx.moveTo(left, y(v));
    ctx.lineTo(width - right, y(v));
    ctx.stroke();
    ctx.fillStyle = muted;
    ctx.fillText(formatY ? formatY(v) : v.toFixed(step < 1 ? 1 : 0), left - 6, y(v));
  }
}

function drawNodes(ctx, nodes, x, y, kMin, kMax) {
  const color = cssVar("--gold", "#f5d06b");
  ctx.lineWidth = 2;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  nodes.forEach((node, i) => {
    if (node.K < kMin || node.K > kMax) return;
    ctx.beginPath();
    ctx.arc(x(node.K), y(node.volPts), 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillText(String(i + 1), x(node.K), y(node.volPts) - 7);
  });
}

export function drawSmile(canvas, { strikes, curves: rawCurves, F, nodes = [], padRight = PAD.right }) {
  const { ctx, width, height } = sizeCanvas(canvas);
  const curves = withResolvedColors(rawCurves);
  ctx.clearRect(0, 0, width, height);
  if (strikes.length < 2 || curves.length === 0 || width === 0 || height === 0) return;

  const muted = cssVar("--steel", "#8a94a6");
  const marker = cssVar("--offer", "#f0a050");

  const kMin = strikes[0];
  const kMax = strikes[strikes.length - 1];
  const allVols = [...curves.flatMap((c) => c.volPts), ...nodes.map((n) => n.volPts)];
  let vMin = Math.min(...allVols);
  let vMax = Math.max(...allVols);
  const vPad = Math.max((vMax - vMin) * 0.1, 0.5);
  vMin -= vPad;
  vMax += vPad;

  const plotW = width - PAD.left - padRight;
  const plotH = height - PAD.top - PAD.bottom;
  const x = (K) => PAD.left + ((K - kMin) / (kMax - kMin)) * plotW;
  const y = (v) => PAD.top + (1 - (v - vMin) / (vMax - vMin)) * plotH;

  ctx.font = "11px system-ui, sans-serif";
  ctx.lineWidth = 1;
  drawGridY(ctx, vMin, vMax, y, width, PAD.left, padRight);

  const kStep = niceStep(kMax - kMin, 5);
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (let K = Math.ceil(kMin / kStep) * kStep; K <= kMax; K += kStep) {
    ctx.fillStyle = muted;
    ctx.fillText(String(K), x(K), height - PAD.bottom + 6);
  }

  if (F >= kMin && F <= kMax) {
    ctx.strokeStyle = marker;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(x(F), PAD.top);
    ctx.lineTo(x(F), height - PAD.bottom);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = marker;
    ctx.textAlign = "left";
    ctx.fillText(`F ${F.toFixed(2)}`, x(F) + 4, PAD.top);
  }

  for (const curve of curves) {
    ctx.strokeStyle = curve.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    strikes.forEach((K, i) => {
      if (i === 0) ctx.moveTo(x(K), y(curve.volPts[i]));
      else ctx.lineTo(x(K), y(curve.volPts[i]));
    });
    ctx.stroke();
    ctx.fillStyle = curve.color;
    strikes.forEach((K, i) => {
      ctx.beginPath();
      ctx.arc(x(K), y(curve.volPts[i]), 2, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  drawNodes(ctx, nodes, x, y, kMin, kMax);
  drawLegend(ctx, curves, PAD.left + 4, 0);
}

const HISTORY_PAD = { left: 48, right: 44, top: 22, bottom: 22 };

function paddedExtent(values, minPad) {
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  const pad = Math.max((hi - lo) * 0.1, minPad);
  lo -= pad;
  hi += pad;
  return [lo, hi];
}

function drawSeries(ctx, values, x, y, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  values.forEach((v, i) => {
    if (i === 0) ctx.moveTo(x(i), y(v));
    else ctx.lineTo(x(i), y(v));
  });
  ctx.stroke();
}

function drawAxisLabels(ctx, lo, hi, y, xPos, align, color) {
  const step = niceStep(hi - lo, 4);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
    ctx.fillText(v.toFixed(step < 1 ? 1 : 0), xPos, y(v));
  }
  return step;
}

export function drawHistory(canvas, { F, atmPts, numSteps }) {
  const { ctx, width, height } = sizeCanvas(canvas);
  ctx.clearRect(0, 0, width, height);
  if (F.length === 0 || width === 0 || height === 0) return;

  const muted = cssVar("--steel", "#8a94a6");
  const line = cssVar("--line", "rgba(195,202,214,0.16)");
  const fColor = cssVar("--bid", "#4fb3e8");
  const volColor = cssVar("--offer", "#f0a050");

  const [fLo, fHi] = paddedExtent(F, 1);
  const [vLo, vHi] = paddedExtent(atmPts, 0.5);
  const plotW = width - HISTORY_PAD.left - HISTORY_PAD.right;
  const plotH = height - HISTORY_PAD.top - HISTORY_PAD.bottom;
  const x = (step) => HISTORY_PAD.left + (step / numSteps) * plotW;
  const yF = (v) => HISTORY_PAD.top + (1 - (v - fLo) / (fHi - fLo)) * plotH;
  const yV = (v) => HISTORY_PAD.top + (1 - (v - vLo) / (vHi - vLo)) * plotH;

  ctx.font = "11px system-ui, sans-serif";
  ctx.lineWidth = 1;
  const fStep = niceStep(fHi - fLo, 4);
  ctx.strokeStyle = line;
  for (let v = Math.ceil(fLo / fStep) * fStep; v <= fHi; v += fStep) {
    ctx.beginPath();
    ctx.moveTo(HISTORY_PAD.left, yF(v));
    ctx.lineTo(width - HISTORY_PAD.right, yF(v));
    ctx.stroke();
  }
  drawAxisLabels(ctx, fLo, fHi, yF, HISTORY_PAD.left - 6, "right", fColor);
  drawAxisLabels(ctx, vLo, vHi, yV, width - HISTORY_PAD.right + 6, "left", volColor);

  const sStep = niceStep(numSteps, 5);
  ctx.fillStyle = muted;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (let s = 0; s <= numSteps; s += sStep) ctx.fillText(String(s), x(s), height - HISTORY_PAD.bottom + 6);

  drawSeries(ctx, F, x, yF, fColor);
  drawSeries(ctx, atmPts, x, yV, volColor);

  ctx.textBaseline = "top";
  ctx.textAlign = "left";
  ctx.fillStyle = fColor;
  ctx.fillText("F", HISTORY_PAD.left, 4);
  ctx.fillStyle = volColor;
  ctx.fillText("Your ATM vol", HISTORY_PAD.left + 16, 4);
}

const LINES_PAD = { left: 64, right: 12, top: 18, bottom: 22 };

export function drawLines(canvas, { series: rawSeries, numSteps, minPad = 0.5, formatY }) {
  const { ctx, width, height } = sizeCanvas(canvas);
  const series = withResolvedColors(rawSeries);
  ctx.clearRect(0, 0, width, height);
  const values = series.flatMap((s) => s.values);
  if (values.length === 0 || width === 0 || height === 0) return;

  const muted = cssVar("--steel", "#8a94a6");
  const [lo, hi] = paddedExtent(values, minPad);
  const plotW = width - LINES_PAD.left - LINES_PAD.right;
  const plotH = height - LINES_PAD.top - LINES_PAD.bottom;
  const x = (s) => LINES_PAD.left + (s / numSteps) * plotW;
  const y = (v) => LINES_PAD.top + (1 - (v - lo) / (hi - lo)) * plotH;

  ctx.font = "11px system-ui, sans-serif";
  ctx.lineWidth = 1;
  drawGridY(ctx, lo, hi, y, width, LINES_PAD.left, LINES_PAD.right, formatY);

  const sStep = niceStep(numSteps, 5);
  ctx.fillStyle = muted;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (let s = 0; s <= numSteps; s += sStep) ctx.fillText(String(s), x(s), height - LINES_PAD.bottom + 6);

  for (const s of series) drawSeries(ctx, s.values, x, y, s.color);
  drawLegend(ctx, series, LINES_PAD.left + 4, 2);
}
