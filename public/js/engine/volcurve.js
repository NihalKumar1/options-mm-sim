import { black76 } from "./pricing.js";

const FIELDS = ["atm", "skew", "curv"];
const SLOPE_BUMP_PTS = 0.01;

export function volDecimalAt(curvePts, K, F, volFloorPts = 1.0) {
  const { atm, skew, curv } = curvePts;
  const m = Math.log(K / F) / 0.1;
  return Math.max(atm + skew * m + curv * m * m, volFloorPts) / 100;
}

export function bump(curvePts, field, deltaPts) {
  if (!FIELDS.includes(field)) throw new Error(`bump: field must be one of ${FIELDS.join(", ")}, got ${field}`);
  if (!Number.isFinite(deltaPts)) throw new Error(`bump: deltaPts must be finite, got ${deltaPts}`);
  return { ...curvePts, [field]: curvePts[field] + deltaPts };
}

export function slopePerSkewPt(type, F, K, tYears, r, curvePts) {
  const priceAt = (pts) => black76(type, F, K, tYears, r, volDecimalAt(pts, K, F)).price;
  const up = priceAt(bump(curvePts, "skew", SLOPE_BUMP_PTS));
  const down = priceAt(bump(curvePts, "skew", -SLOPE_BUMP_PTS));
  return (up - down) / (2 * SLOPE_BUMP_PTS);
}
