const PAD = { left: 40, right: 12, top: 14, bottom: 26 };

function cssVar(name, fallback) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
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

export function drawSmile(canvas, { strikes, volPts, F }) {
  const { ctx, width, height } = sizeCanvas(canvas);
  ctx.clearRect(0, 0, width, height);
  if (strikes.length < 2 || width === 0 || height === 0) return;

  const muted = cssVar("--steel", "#8a94a6");
  const line = cssVar("--line", "rgba(195,202,214,0.16)");
  const curve = cssVar("--link", "#4563f2");
  const marker = cssVar("--offer", "#f0a050");

  const kMin = strikes[0];
  const kMax = strikes[strikes.length - 1];
  let vMin = Math.min(...volPts);
  let vMax = Math.max(...volPts);
  const vPad = Math.max((vMax - vMin) * 0.1, 0.5);
  vMin -= vPad;
  vMax += vPad;

  const plotW = width - PAD.left - PAD.right;
  const plotH = height - PAD.top - PAD.bottom;
  const x = (K) => PAD.left + ((K - kMin) / (kMax - kMin)) * plotW;
  const y = (v) => PAD.top + (1 - (v - vMin) / (vMax - vMin)) * plotH;

  ctx.font = "11px system-ui, sans-serif";
  ctx.lineWidth = 1;

  const vStep = niceStep(vMax - vMin, 4);
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (let v = Math.ceil(vMin / vStep) * vStep; v <= vMax; v += vStep) {
    ctx.strokeStyle = line;
    ctx.beginPath();
    ctx.moveTo(PAD.left, y(v));
    ctx.lineTo(width - PAD.right, y(v));
    ctx.stroke();
    ctx.fillStyle = muted;
    ctx.fillText(v.toFixed(vStep < 1 ? 1 : 0), PAD.left - 6, y(v));
  }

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
    ctx.fillText(`F ${F}`, x(F) + 4, PAD.top);
  }

  ctx.strokeStyle = curve;
  ctx.lineWidth = 2;
  ctx.beginPath();
  strikes.forEach((K, i) => {
    if (i === 0) ctx.moveTo(x(K), y(volPts[i]));
    else ctx.lineTo(x(K), y(volPts[i]));
  });
  ctx.stroke();

  ctx.fillStyle = curve;
  strikes.forEach((K, i) => {
    ctx.beginPath();
    ctx.arc(x(K), y(volPts[i]), 2, 0, Math.PI * 2);
    ctx.fill();
  });
}
