# M1: Pricing core

> Paste the prompt below into Claude Code from the repo root.

---

Read `CLAUDE.md` and `docs/SPEC.md` §3.1, §3.2, §3.4, §3.5, §4.1. We're doing **Milestone M1 only**. Confirm D4 (day count) and D7 (multiplier) with me first.

**Goal:** a pure, well-tested pricing library in `web/js/engine/`.

**Build:**
1. `pricing.js`
   - `normCdf(x)` and `normPdf(x)`. Use a high-precision erf (W. J. Cody's rational approximation, or similar, with abs error < 1e-12 if practical; at least 1e-7). No dependencies.
   - `black76(type, F, K, T, r, sigma)` → `{ price, delta, gamma, vega, theta }`, where vega is per 1 vol point and theta is per calendar day, computed numerically as `price(T − 1/365) − price(T)`. Handle T ≤ 0 or sigma ≤ 0 by returning intrinsic value with sane Greeks (SPEC §3.4).
   - `roundToTick(x, tick, mode)` with modes `"down" | "up" | "nearest"`. Make it robust to float error (e.g. 14.85 / 0.05 must not round to 296.999…).
   - `toEighths(x)` → a display string such as `"14 7/8"`, and `fromEighths(str)`.
2. `volcurve.js`
   - `volAt({atm, skew, curv}, K, F, volFloor=1.0)` → vol in **decimal** (0.21), using SPEC §3.5 (m = ln(K/F)/0.10).
   - `bump(params, field, delta)` → a new params object (immutable).
   - `slope(type, F, K, T, r, params)` → ∂price/∂skew per 1.0 skew point, by central difference.
3. `strikes.js` (small helper): `buildStrikes(scenario)` → sorted array of strikes; `atmStrike(strikes, F)`.

**Tests (`tests/js/pricing.test.js`, `volcurve.test.js`):**
- Known values: pick at least 4 cases and compute the expected numbers with an independent method (e.g. a Python snippet using `scipy.stats.norm` that you show me). Include deep ITM/OTM, short T, and high vol.
- Put-call parity: `C − P = e^(−rT)(F − K)` within 1e-9, over a grid of (K, T, σ).
- Finite-difference checks: delta ≈ ∂P/∂F, gamma ≈ ∂²P/∂F², vega ≈ ∂P/∂σ / 100.
- `roundToTick` edge cases; eighths round-trip.
- `volAt`: at K = F it equals atm; the sign of the skew effect; the floor applies.

**Acceptance criteria:** all tests green; the engine modules import under Node with no DOM; every exported function has a JSDoc comment that states its units.

**Don't:** build any UI yet.
