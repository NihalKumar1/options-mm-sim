export function volDecimalAt(curvePts, K, F, volFloorPts = 1.0) {
  const { atm, skew, curv } = curvePts;
  const m = Math.log(K / F) / 0.1;
  return Math.max(atm + skew * m + curv * m * m, volFloorPts) / 100;
}
