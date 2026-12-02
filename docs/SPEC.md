# PSU Quants Options Market-Making Simulator: Design Spec

Status: v1.0 (M8). Items marked **DECISION** are open. Each one has a *proposed default*, so work can start, but confirm or change them before the milestone that depends on them (see §12).

Inspiration: Akuna Capital's in-house options market-maker trainer (YouTube: "Akuna Capital options market-maker simulator", 2019). We copy the *ideas* (option board, vol controls, position Greeks, combos, live market) and build our own web version.

---

## 1. Goals

- A browser game where a player market-makes options on one futures contract: keep a vol curve, quote every strike, take fills from scripted order flow, hedge, and manage risk.
- **Seeds 1–100.** A seed number alone defines the whole game: scenario type, market parameters, futures path, hidden "true" vol path, every customer order, and the competitor's quotes.
- **Starting a game** picks a random seed (1–100) by default. Players can type in a specific seed instead, e.g. so a whole meeting plays seed 42.
- **Club meetings:** ~20 people play the same seed, each on their own clock. Two players on the same seed face exactly the same market; only their own quotes and actions differ.
- **Super-light leaderboard:** finish a game, type a name, post the score. One board per seed, showing each name's best score. Retries are allowed, and every run can be posted. Nothing is live: no rooms, no sockets, no auto-refresh.
- **Scoring:** at Game Over, the final P&L is marked against the hidden true vol surface, minus explicit penalties for how long the delta and vega limits were breached.
- Lives at its own subdomain, `ommsim.psuquants.com` (D6), linked from a new "OMM Sim" tab page on psuquants.com (`options.html`), the same way `exchange.html` links to `exchange.psuquants.com`.

### Non-goals
- Anti-cheat of any kind (score verification, action-log uploads, rate limits, one-attempt rules). The leaderboard trusts what the browser posts.
- Real market data, real money, or accounts with passwords.
- Multiple underlyings or expiries (one future, one expiry per seed).
- Players trading against each other. Each player sees only the scripted market.

---

## 2. Architecture

```
 Browser (all game logic)                          Vercel
 ┌──────────────────────────────────┐             ┌──────────────────────────┐
 │ UI (board, controls, charts)     │  GET files  │ CDN: public/ (pages, css,│
 │        │ actions        ▲ state  │ ◄────────── │ js, scenarios JSON)      │
 │        ▼                │        │             ├──────────────────────────┤
 │ Engine (pure, deterministic)     │  POST once  │ Function (FastAPI):      │
 │  prng · scenario · pricing       │ ──────────► │ POST /api/scores         │
 │  volcurve · tape · engine · score│  name+score │ GET  /api/leaderboard    │
 └──────────────────────────────────┘             │ GET  /healthz            │
                                                  └────────────┬─────────────┘
                                                               │ SQLAlchemy
                                                  ┌────────────▼─────────────┐
                                                  │ Neon Postgres: `scores`  │
                                                  └──────────────────────────┘
```

**The simulation runs entirely in the browser.** The server never runs a tick. The static frontend comes from a CDN, and the server only has two tiny endpoints: post a score, and read a seed's leaderboard. With ~20 people posting once each at the end of a game, the load is trivial.

**D1: Python framework (settled in M0).** FastAPI + Uvicorn, matching the exchange so club devs only need to know one stack.

**D2: Frontend tooling (settled in M0).** Plain HTML/CSS + native ES modules, no build step, matching the exchange (`/static/*.js`). Charts are drawn on `<canvas>` by hand, with no chart library.

**D3: Hosting layout (settled; moved to Vercel after M1).** Vercel. Everything in `public/` (pages, CSS, JS, and the scenario JSON) is served from Vercel's CDN with clean URLs (`/play` serves `play.html`), configured in `vercel.json` along with `Cache-Control: no-cache` on every path. The FastAPI app (`server/app.py`) runs as one Vercel Function, found through `[tool.vercel] entrypoint = "server.app:app"` in `pyproject.toml`, and handles only `/api/*` and `/healthz`. Locally the same app also serves `public/` (it skips that when Vercel's `VERCEL` env var is set), so `uvicorn` alone runs the full site. It isn't on Render because the game runs entirely in the browser, so the site should load instantly from a CDN instead of waiting about a minute for a sleeping free Render service to start. The exchange stays on Render because it needs a long-running WebSocket server, which this app doesn't.

---

## 3. Market model

### 3.1 Instruments
- **Underlying:** one futures contract, e.g. "PSQ" (fictional). Initial price `F0` comes from the generated scenario (e.g. 370).
- **Options:** European calls and puts on the future, with one expiry. Strikes run from `strikeMin` to `strikeMax` in steps of `strikeStep` (e.g. 260 to 560 by 10, which is 31 strikes).
- **Multiplier:** `multiplier` dollars per point (default 100, D7 settled in M1). It's used for P&L and dollar Greeks.
- **Tick sizes:** option prices tick at `optionTick` (default 0.05). The display can toggle between decimals and eighths, but internally everything is decimal. Futures tick at `futuresTick` (default 0.25).

### 3.2 Time
- One game = `numSteps` discrete **steps** (default 300).
- Real-time pacing: `msPerStep` = 1000 ms, so a game takes about 5 minutes. There's no speed control and **no pause**: once started, the clock runs to step N (Reset restarts the seed), so everyone's game takes the same time.
- Time to expiry at step `s`: `daysToExpiry(s) = daysAtStart − s · daysPerStep`, and `T = daysToExpiry / 252` (`tYearsFromDays`). All day counts (`daysAtStart`, `daysPerStep`, DTE) are **trading days** (D4 settled in M1: 252).
- Interest rate `r` is constant per scenario (default 0.05). With futures options it only enters through discounting.

### 3.3 Hidden "true" market (from the tape)
For every step `s = 0 … numSteps` the tape holds:
- `F[s]`: futures price. It follows GBM, `F[s+1] = F[s] · exp(μΔt − ½σ_r²Δt + σ_r√Δt · Z)`, where `σ_r` is the realized vol (it can change by regime), `μ` is an optional drift (used by trend scenarios), `Δt = daysPerStep/252`, and `Z ~ N(0,1)` comes from the seeded PRNG. Optional scripted jumps: `{step, pct}`.
- `trueVol[s]`: the true vol-surface parameters `{atm, skew, curv}`. **They drift during the game** along a seeded path (§3.3.1). The player never sees these numbers and has to *infer* them from the order flow.

The true theo of any option at step `s` is Black-76 using `F[s]`, `T(s)`, and `trueVol[s]` evaluated at that strike.

#### 3.3.1 True vol path
- **Opening surface** `open = {atm, skew, curv}`: the implied vol surface the board opens with. The player's controls start here.
- **Start:** `trueVol[0] = open + small seeded offset`, drawn uniformly in ±`trueVolStartOffset` for each parameter (e.g. ATM ± up to 0.5 vol pt), so the player is slightly off from step 1.
- **Middle:** waypoints set by the scenario type, with seeded sizes and timings (e.g. VOLSPIKE: ATM +3 to +6 pts around mid-game, then fades; SKEWSHIFT: skew steepens and partly recovers). The path is linear between waypoints, plus independent per-step seeded jitter `N(0, trueVolStepNoise)` on every step except 0 and `numSteps` (it doesn't accumulate).
- **End:** after the last waypoint the path **holds at that waypoint's level** (plus the per-step jitter), and `trueVol[numSteps]` is exactly that level. With no waypoints (COMPETE) it holds at the start level. So **the surface the game is marked against at Game Over is where the scenario left the market**: where a market maker who tracked the flow perfectly would have their curve, not a fresh random draw.

### 3.4 Pricing: Black-76
For a future price F, strike K, time T (years), rate r and vol σ:
```
d1 = (ln(F/K) + ½σ²T) / (σ√T)
d2 = d1 − σ√T
DF = e^(−rT)
Call = DF · (F·N(d1) − K·N(d2))
Put  = DF · (K·N(−d2) − F·N(−d1))
Δ_call = DF·N(d1)        Δ_put = −DF·N(−d1)
Γ      = DF·n(d1) / (F·σ·√T)
Vega   = DF·F·n(d1)·√T / 100          (per 1 vol point)
Theta  = theo(T − 1/252) − theo(T)    (per trading day, computed numerically)
```
`N` is the standard normal CDF and `n` is the PDF. Implement `N` with a high-precision erf approximation (e.g. W. J. Cody's, or Abramowitz-Stegun 7.1.26 at minimum). Test it against known values.

Edge cases: when T ≤ 0 or σ ≤ 0, return the discounted intrinsic value `DF·max(F−K, 0)` (call) or `DF·max(K−F, 0)` (put) with `DF = e^(−r·max(T, 0))`, so DF = 1 at or past expiry. Delta is +DF for an ITM call, −DF for an ITM put, and 0 when OTM or exactly at the money (K = F). Gamma = vega = 0. Theta uses the same formula as above (so it is 0 once T ≤ 0).

### 3.5 Vol curves
**True curve** (hidden; the opening surface and `trueVol[s]`): parameterized by `{atm, skew, curv}` in vol points (e.g. atm = 21.0 means 21%):
```
m(K)  = ln(K / F) / 0.10                    (moneyness in units of 10% log-moneyness)
σ(K)  = (atm + skew·m + curv·m²) / 100      (floored at volFloor, e.g. 1%)
```
- Sign convention: with a negative skew, low strikes (OTM puts) carry higher vol.

**Player's curve:** six vol nodes `nodeVolPts` (vol points) at fixed deltas: 5Δ, 20Δ and 40Δ puts, then 40Δ, 20Δ and 5Δ calls (`NODES` in `nodecurve.js`).
```
σref    = mean(node 40Δ put, node 40Δ call) / 100           (floored at 1%)
x_i     = σref²·T/2 − d1_i·σref·√T                          (log-moneyness ln(K/F) of node i)
d1_i    = N⁻¹(1 − Δ_i) for puts, −N⁻¹(Δ_i) for calls        (undiscounted forward delta)
σ(K)    = PCHIP through (x_i, node_i) at x = ln(K/F); linear past the outer nodes using the end segment's slope; floored at 1%
```
- Node strikes `K_i = F·e^(x_i)` **float with F** (sticky-moneyness) and move slightly as T shrinks and as the 40Δ nodes move σref. Raising all six nodes together spreads them out a little, so far-wing strikes past the 5Δ nodes can move less than the bump (or even down).
- Monotone cubic (Fritsch–Butland PCHIP) never overshoots: a bump to node i only changes the curve between nodes i−1 and i+1 (and the linear wing if i is an end node).
- At step 0 the nodes sample the opening quadratic at the node strikes (`nodesFromQuadratic`, four fixed-point passes for σref).
- Player controls: 12 buttons under the smile, ▲ above and ▼ below each node, with one shared tick size (scenario `volTickPts`, default 0.10, editable). Keys 1–6 raise nodes 1–6, Shift+1–6 lower them. Each press becomes a `bumpVol {node, deltaPts}` action.
- Whole-curve shift: big ▲/▼ buttons on the right edge of the smile chart, and the Up/Down arrow keys, queue six `bumpVol` actions at once (one per node, same tick). There is no separate engine action.
- Skew knob: a "Skew ▲ ▼ Tick [0.10] skew pts" row right under the node buttons. It has its own tick (default 0.10 skew points, editable, separate from the vol tick) and no keyboard shortcut. ▲ steepens put skew and ▼ flattens it. One click of `s` skew points queues six `bumpVol`s with `bump_i = −s · x_i / 0.10` (`steepenNodeBumpsPts`), where `x_i` is node i's log-moneyness, so the move is in the hidden curve's skew units (`m = ln(K/F)/0.10`; steepening makes `skew` more negative): puts go up, calls go down, the wings move most and ATM barely moves. The weights use the preview nodes and the current `T` at click time.
- There is no Slope Greek (it was tied to the skew parameter).

### 3.6 Player quotes
For each strike and each type (call/put):
```
bid = roundDown(theo_player − edge, optionTick)
ask = roundUp  (theo_player + edge, optionTick)
size = quoteSize
```
- `edge` is set globally, with optional per-strike overrides, and has a minimum of one tick: a smaller edge is clamped up to `optionTick`. A vega-scaled edge (`edge = max(minEdge, edgeVegaMult · vega)`) is a stretch goal.
- `quoteSize` is set globally, with per-strike override. A size of 0 pulls that strike's quotes.
- A per-strike override (edge, size, or both) applies to both the call and the put at that strike.
- A "pull all" kill switch (`pulled = true`) zeroes every quote, and a "requote" clears the switch. Requote does not undo per-strike size-0 overrides, so a strike pulled that way stays pulled.
- A pulled quote has no prices (`bid`/`ask` are `null`) and size 0 on both sides. Its theo and Greeks are still computed and shown.
- Bids are floored at 0. When `roundDown(theo − edge)` is ≤ 0, the bid is 0 with size 0 (no bid, so nobody can sell to the player at 0), shown as "—". The ask is still quoted.

### 3.7 Competitor market maker (scripted)
- The competitor's quotes come from the tape: for each step `0 … numSteps` and some strikes, `{strike, type, bid, bidSize, ask, askSize}`. They're computed from the true theo with a scripted edge, plus "aggressive episodes" where it improves inside the player's typical width.
  - **Which strikes:** every step, calls and puts at each strike whose true call delta is inside `competitor.quoteDeltaBand` (e.g. `[0.1, 0.9]`).
  - **Prices:** `bid = roundDown(trueTheo − edge)`, `ask = roundUp(trueTheo + edge)` to `optionTick`, size `competitor.size` on both sides. A bid ≤ 0 is 0 with size 0 (same as §3.6). `edge` is `baseEdge`, or `aggressiveEdge` during an episode.
  - **Aggressive episodes:** `aggressiveEpisodes` of them. Each lasts a seeded length in `episodeSteps: [lo, hi]` and covers a block of `episodeStrikes` strikes centered on the ATM strike at the step it starts.
- The competitor never reads the player's quotes, which keeps every player's market identical.
- On the board, a strike where the competitor is strictly better than the player shows the competitor's price, and the cell loses its "you're on it" highlight (the white cell in the Akuna sim).

### 3.8 Customer order flow (scripted)
Each tape event is a customer order:
```
{ step, id, kind: "option"|"spread", legs: [{strike, type, ratio}],
  side: "buy"|"sell", size, limit, label }
```
- **Limit** = the order's true theo *at that step* + `side · aggression`, where aggression comes from the scenario (informed flow uses small aggression, noise flow is wider). A buy order's limit is the most it will pay; a sell order's limit is the least it will accept.
- **Mix (per scenario):** the share of informed orders (priced from the true vol, so they lean on the player if their vol is wrong) vs noise orders (random around the true theo). Informed flow is the teaching signal: *if you keep getting lifted on calls, your vol is too low.* Because the true vol drifts, the player has to keep reading the flow all game.
- **Arrivals:** Poisson with rate `ordersPerStep` (it can vary by regime). Strikes are weighted toward at-the-money, and the side is a coin flip. An informed order only crosses the player's quote when the player's theo is off from the true theo by more than `edge − informedAggression`, so a wrong vol shows up as one-sided fills (lifted on offers means vol is too low; hit on bids means it's too high). The tape is generated without looking at the player, so it stays the same for everyone.
- **Spreads:** verticals, butterflies, risk reversals, straddles/strangles, with ratios. They're priced as the sum of the legs' true theos, and the limit applies to the whole package.
- **Generation details (settled in M3):**
  - Orders arrive at steps `1 … numSteps` (step 0 is the opening state). `id` is a sequential integer from 1 across the tape. Orders carry exactly the keys above.
  - Informed orders use aggression `informedAggression`; each noise order draws its aggression uniformly from `[0, noiseAggression]`.
  - A single-option order's limit is floored at one `optionTick` (nobody sells an option for nothing). Spread limits aren't floored: a risk reversal can trade at a credit.
  - Strike weighting `gaussianDelta`: weight = `exp(−(Δcall − 0.5)² / (2·width²))`, using the true call delta at that step.
  - Single options are the OTM option at their strike (a call if K ≥ F, a put if K < F) with probability `flow.otmShare`, otherwise the ITM one.
  - Spread structures, with the leg width drawn as 1 or 2 strikes and the center drawn (by strike weight) only from strikes where every leg fits:
    - vertical: OTM type, +1 at the center, −1 one width further OTM;
    - butterfly: OTM type, 1:−2:1;
    - risk reversal: +call above, −put below;
    - straddle: +call, +put at the same strike;
    - strangle: +put below, +call above.
  - Labels: `C 370`, `C 370/380 vert`, `C 360/370/380 fly`, `RR 360P/380C`, `370 straddle`, `360/380 strangle`.

### 3.9 Matching rules (applied by the engine each step)
For each customer order arriving at step `s`, in tape order:
1. Compute the player's best price for the order:
   - single option: the player's ask for a buy, bid for a sell;
   - spread: the sum of the player's leg quotes in the direction of the trade (customer buys the spread → buys legs with positive ratio at the player's ask and sells legs with negative ratio at the player's bid). The player's spread size = min over legs of floor(quoteSize / |ratio|).
2. Compute the competitor's best price the same way (spreads: only if the competitor quotes every leg).
3. If neither price crosses the limit, the order goes unfilled and is logged as "no trade" in the ticker.
4. Otherwise, whoever has the better price gets filled, up to their size. **Ties: the player wins** (*proposed*; it gives cleaner feedback and is tunable). Any remainder goes to the other side if their price also crosses.
5. The player's fills trade at the player's prices; per leg, the price is the leg's quote. Each fill goes into the trade list. Every fill (player or competitor) goes into the market-trades ticker.

Details (settled in M4):
- Orders arriving at step `s` match against the player's quotes repriced at `F[s]`, `T(s)` (with this step's actions applied) and against the competitor's step-`s` quotes from the tape.
- **Size is used up within a step.** Each fill reduces the size of the quotes it hit (`qty·|ratio|` per leg) on both the player's and the competitor's side, so a later order in the same step sees only what's left. Both books go back to full size at the next step.
- Any size left after both sides have filled what crosses goes unfilled. Only an order with no fill at all is logged as "no trade".
- Price comparisons (crossing the limit, and ties) use a tolerance of `1e-9`, so sums of tick prices compare exactly.

### 3.10 Player-initiated trades
- **Hit/lift the competitor:** clicking a competitor bid/ask on the board trades with it at that price, up to its size. This is queued as an action (§4.3). A left click sends the player's left-click size and a right click the right-click size (§6); the engine fills `min(size, remaining)`. The action fills against the quote the player saw (the current step's competitor quote, less anything already traded this step), and a hit with no size left is rejected with an `actionRejected` event rather than an error.
- **Resting combo quotes:** the tape can also post `{id, spread: {legs, label}, bid, ask, size, ttlSteps}` resting quotes from "other participants", keyed by the step they're posted. Arrivals are Poisson with rate `restingCombos.perStep`. The structure is drawn like a customer spread, and the prices are the package's true theo ∓ a half-width drawn uniformly from `restingCombos.halfWidth: [lo, hi]`, rounded down/up to `optionTick`. Size comes from `flow.sizeDist`, and TTL from `ttlSteps: [lo, hi]`. They appear in the Combos window, and the player trades them by clicking a combo's bid (sell) or ask (buy) with the left- or right-click size (§6).
  - A combo posted at step `p` with `ttlSteps` N is live at steps `p … p+N−1`.
  - Trading one is the queued action `tradeCombo {comboId, side, qty}` (side is the player's: `buy` pays the ask, `sell` receives the bid). Like a hit, it fills against the combos live at the step the player saw. It fills `min(qty, remaining)`. A combo that isn't live (expired, not yet posted, or fully traded) gives `actionRejected` ("That combo quote is no longer live").
  - Trading uses up size for good: the remainder stays live until the TTL ends, and a fully traded combo disappears. Engine state tracks this in `comboUsed` (id → qty).
  - Leg prices on the fill: every leg after the first is priced at the player's theo, and the first leg takes the residual, so Σ ratio·price equals the quoted price. Cash and edge depend only on that sum.
- **Futures hedge:** buy or sell N futures at `roundToTick(F[s], futuresTick, "nearest") ± futuresHalfSpread` (default 1 tick), so fills land on the futures tick grid. Futures are marked at raw `F[s]`. The UI has only **Buy 10** and **Sell 10** buttons, each sending `tradeFutures {side, qty: 10}`. There's no flatten action or shortcut: the player works out their own hedge from the Δ readout.

### 3.11 Positions, P&L, Greeks
- Position per instrument (calls and puts per strike, futures), plus cash.
- **Net per-strike position** (the "T Pos" column) = call position + put position at the same strike, because a call and a put at the same strike are equivalent once the future hedge is accounted for (put-call parity). Show the call/put split in a tooltip.
- **Live P&L during the game** = cash + Σ position · mark · multiplier, where the mark for options is the *player's own theo* (that's how desks look at "theoretical edge"). The **true** P&L is revealed only at Game Over (§5.1).
- **Position Greeks** (left panel): Delta (futures-equivalent contracts), Gamma, $Gamma (= Γ·F²/100·multiplier, the $ delta change per 1% move), Vega ($ per vol pt), Theta ($ per trading day), P&L. In code the keys carry their units: `deltaContracts`, `gammaContractsPerPt`, `dollarGammaPerPct`, `vegaDollarsPerVolPt`, `thetaDollarsPerDay`. The panel uses the same preview quotes as the board (§4.3), so a queued vol change moves the Greeks and P&L at once; queued trades show once they fill.
- **Edge captured** on a player fill = `side · qty · Σ ratio·(theo − price) · multiplier` in $, where theo is the player's theo at the fill (raw F for futures).

---

## 4. Engine design

### 4.1 Pure functions
All engine code lives in `public/js/engine/` and is **pure and DOM-free**. It must run unchanged under Node for tests.
- `prng.js`: `createRng(seedString)` → sfc32 seeded via cyrb128, with `uniform()`, `normal()` (Box-Muller with caching), `int(lo, hi)` (inclusive), `poisson(λ)`, `weightedChoice(items, weights)`, and `fork(label)`. A fork is `createRng(seedString + "/" + label)`, so it doesn't depend on how many draws the parent has taken. Also `hashString(str)` → 32 hex chars. **`Math.random` is banned in the engine** (and so are `Date.now`, `new Date` and `performance.now`; a test greps for them). The UI may use `Math.random`, but only to pick a random seed number (`ui/seedpick.js`).
- `seed.js`: `SEED_MIN`/`SEED_MAX`, `parseSeed(input)` → integer 1–100. It accepts integers, or strings of digits after trimming; anything else throws "Seed must be a whole number from 1 to 100, got …".
- `scenario.js`: `ENGINE_VERSION`, `generateScenario(seed, templates)` → a concrete scenario object (§4.2, §9), and `validateScenario` (from `validate.js`), which throws a clear error naming the field.
- `hash.js`: `stableHash(value)` (sorted keys; Maps as sorted entries). `market.js`: `regimeAt`, `daysToExpiryAt`, `tYearsAt`, `trueQuote`. `truevol.js`, `flow.js` and `competitor.js` build their parts of the tape. `queue.js`: `createActionQueue()` → `{push(action, step), pending(), drain(), clear(), size()}`.
- `pricing.js`: `DAYS_PER_YEAR` (252), `tYearsFromDays(days)`, `normCdf`/`normPdf`, `black76(type, F, K, tYears, r, volDecimal)` → `{ price, delta, gamma, vegaPerVolPt, thetaPerDay }` (price in points, delta per point of F, gamma per point², vega in points per vol point, theta in points per trading day), `roundToTick(x, tick, mode)` (`"down" | "up" | "nearest"`, nearest breaks half-ticks toward +∞), `toEighths(x)` (nearest eighth, reduced fractions: `"14 7/8"`, `"14 1/2"`, `"3/8"`, `"14"`) and `fromEighths(str)`.
- `volcurve.js`: `volDecimalAt(curvePts, K, F, volFloorPts = 1.0)` → decimal vol on the true quadratic.
- `nodecurve.js`: `NODES`, `NODE_COUNT`, `nodeLogMoneyness(nodeVolPts, tYears)`, `nodeStrikes(nodeVolPts, F, tYears)`, `nodeCurve(nodeVolPts, tYears)` → `(K, F) => volDecimal`, `nodeVolDecimalAt(nodeVolPts, K, F, tYears)`, `atmVolPts(nodeVolPts, tYears)`, `nodesFromQuadratic(curvePts, tYears)`, `bumpNode(nodeVolPts, node, deltaPts)`, `SKEW_MONEYNESS_UNIT` (0.1), `steepenNodeBumpsPts(nodeVolPts, tYears, steepenSkewPts)` → six node bumps in vol points, `steepenVolShiftPtsByStrike(nodeVolPts, tYears, F, strikes)` → `Map` strike → vol-point change of the curve for a 1.0 skew-point steepen (§3.5).
- `state.js`: `initPlayerState(scenario, tYears)` → `{ nodeVolPts, edge, edgeOverrides, quoteSize, sizeOverrides, pulled }` (`nodeVolPts` is 6 numbers in vol points; override objects keyed by strike). `quoteBoard(playerState, F, tYears, r, strikes, optionTick)` → one row per strike `{ strike, call, put }`, each side `{ theo, bid, ask, bidSize, askSize, delta, gamma, vegaPerVolPt, thetaPerDay, volPts }` (per contract, in points; §3.6 rounding). `applyAction(playerState, action, optionTick)` → new player state for `bumpVol {node, deltaPts}` (node 0–5), `setEdge {edge}`, `setQuoteSize {size}`, `setStrikeOverride {strike, edge?, size?}`, `clearStrikeOverride {strike}`, `pullAll`, `requote`. It also validates the trade actions `hitCompetitor {strike, type, side, size}` (side is the player's: `buy` lifts the ask, `sell` hits the bid), `tradeFutures {side, qty}`, `flattenDelta` and `tradeCombo {comboId, side, qty}`, and returns the player state unchanged for them (`isTradeAction(type)`). It throws on malformed actions.
- `positions.js`: `emptyPositions()` → `{ calls: {}, puts: {}, futures: 0, cash: 0 }` (positions keyed by strike, zero positions removed, cash in $), `netByStrike(positions, K)` → `{ net, calls, puts }` for the T Pos column. `applyFill(positions, trade, multiplier)` with `trade = { playerSide, qty, legs: [{type: "call"|"put"|"future", strike, ratio, price}] }`. `aggregateGreeks(positions, quoteBoardRows, F, multiplier)` → the unit-named Greeks of §3.11 (delta includes futures). `marksFromBoard(rows, F)`, `pnl(positions, marks, multiplier)` → $, and `zeroGreeks()`.
- `matching.js`: `matchOrder(order, playerBook, competitorBook)` → 0–2 fills `{ orderId, step, label, kind, customerSide, counterparty, qty, price, legs: [{strike, type, ratio, price}] }` (§3.9). Books are `Map("strike:type" → quote)` built by `bookFromBoard(rows)` / `bookFromQuotes(list)`. Also `packageQuote(book, legs, customerSide)`, `consumeFill(book, fill)` (depletes sizes) and `PRICE_EPS`.
- `trading.js`: `applyTradeAction(state, action, step)` for `hitCompetitor`, `tradeFutures` and `tradeCombo`, `matchOrders(state, rows, orders, step)` for a step's customer orders, plus `futuresPrice`. `liveCombos(state)` → the resting combos live at `state.step` with size left, `{ id, spread, bid, ask, size (remaining), postedStep, stepsLeft }`.
- `spreads.js`: constructors `single(type, K)`, `vertical(type, K1, K2)` (+1 at K1, −1 at K2), `butterfly(type, K1, K2, K3)` (1:−2:1), `riskReversal(Kput, Kcall)` (`[+call, −put]`), `straddle(K)` (`[+call, +put]`), `strangle(Kput, Kcall)` (`[+put, +call]`) and `custom(legs)` (throws on malformed or duplicate legs), each returning `{ legs, label }`. `flow.js` builds its structures with them. `spreadLabel(spread)` gives the §3.8 labels for canonical shapes (a vertical must be a debit: calls +1 lower, puts +1 higher; a fly needs evenly spaced strikes) and otherwise a signed generic label such as `+1 C370 −2 C380 +1 C400`. `spreadTheo(spread, rows)` = Σ ratio · leg theo, and `spreadGreeks(spread, rows)` → `{ delta, gamma, vegaPerVolPt, thetaPerDay }` per 1 spread, in board units. `spreadSkewPerSkewPt(spread, rows, volShiftPtsByStrike)` = Σ ratio · leg `vegaPerVolPt` · leg vol shift: points per 1.0 skew point of steepening (first order), positive when the spread gains as put skew steepens. `comboAlert({bid, ask}, theo)` → `{ red: bid ≥ theo, blue: ask ≤ theo }` with `PRICE_EPS`; a null side never lights.
- `strikes.js`: `buildStrikes(scenario)` → `options.strikeMin … strikeMax` by `strikeStep` (throws unless the range is a whole multiple of the step), `atmStrike(strikes, F)` → nearest strike, ties go to the lower strike.
- Units live in names, not comments (CLAUDE.md rule 10). Engine helpers throw an `Error` on malformed input.
- `tape.js`: `buildTape(scenario, seed)` → `{ F, trueVol, orders: Map<step, Order[]>, competitorQuotes: Map<step, Quote[]>, restingCombos: Map<step, Combo[]> }`. It precomputes *everything* that doesn't depend on the player, using `createRng("tape:" + seed)` with forks `futures`, `trueVol`, `flow`, `competitor` and `combos`. `F` and `trueVol` have `numSteps + 1` raw-float entries. It also exports `buildFuturesPath(scenario, rng)` and `tapeHash(tape)`. In the GBM, the move from step s to s+1 uses the realized-vol regime in force at s, and a jump at step j multiplies `F[j]` by `1 + pct`.
- `engine.js`: `initState(scenario, tape)` → `{ scenario, tape, strikes, step, F, daysToExpiry, tYears, player }`. State also holds `positions`, `competitorQuotes` (the current step's, after depletion), `comboUsed` (resting combo id → qty the player has traded), `greeks`, `pnlDollars`, `breaches` (`{deltaBreachSteps, vegaBreachSteps}`), `tally` (`{fills, volume, futuresVolume, edgeDollars}`) and `gameOver`. `step(state, actions)` → `{ state, events }`:
  1. Applies the actions in queue order against the market the player saw (F[s], the step-s competitor quotes).
  2. Advances the clock to s+1 and reprices the player's quotes.
  3. Switches to the step s+1 competitor quotes.
  4. Matches the step s+1 orders in tape order.
  5. Recomputes the Greeks and P&L at the player's own theo.
  6. Checks the limits once with those Greeks (`updateBreaches`), adds the step's fills to `tally`, and sets `gameOver` once the clock reaches `numSteps`.

  Events, all stamped with step s+1:
  - `fill`: a player trade, with `source` = `customer` | `hitCompetitor` | `futures` | `tradeCombo`, `playerSide`, `qty`, `price`, `theo`, `edgeDollars`, `legs` and `label` (plus `comboId` for `tradeCombo`).
  - `marketTrade`: every option print, with `aggressor` = `customer` | `player`, `aggressorSide`, `counterparty` (`player` | `competitor` | `resting`), `kind` (`option` | `spread`), `qty`, `price` and `label`.
  - `noTrade`: an order nobody filled.
  - `actionRejected`: an action that couldn't trade.

  `step` throws once the game is over. `boardRows(state, player?)` gives the quote board at the state's F and T. Also `isFinished(state)`, `applyPlayerActions(player, actions, optionTick)` and `stateHash(state)` (which includes positions, competitor quotes, `comboUsed`, `breaches` and `tally`).
- `scoring.js`: `emptyBreaches()`, `updateBreaches(breachState, greeks, risk)` (+1 per field when `|deltaContracts| > deltaLimit` or `|vegaDollarsPerVolPt| > vegaLimit`; strictly greater, so being exactly at the limit doesn't count), `penaltyDollars(breaches, risk)` → `{ penaltyDelta, penaltyVega, penalty }`, `emptyTally()`, `tallyFills(tally, events)`, `trueMarks(scenario, tape, strikes)` (true theos at `F[N]`, `T(N)`, `trueVol[N]`), and `finalScore(state, tape, scenario)` → `{ pnlOwn, pnlTrue, deltaBreachSteps, vegaBreachSteps, penaltyDelta, penaltyVega, penalty, score, fills, volume, futuresVolume, edgeCaptured }` (§5.1). `finalScore` throws unless `state.step === numSteps`.

### 4.2 Seeds and scenario generation
- A **seed** is an integer from **1 to 100**. It's the only thing a player needs to share ("everyone play seed 42").
- **Scenario templates** live in `public/scenarios/templates/*.json` and are listed in a fixed order in `public/scenarios/index.json`: CALM, VOLSPIKE, SKEWSHIFT, TREND, PICKOFF, COMPETE. Each template is a scenario type with a one-line description shown at Game Over. It has a selection `weight`, fixed fields, and `{min, max}` ranges for anything that should vary by seed (F0, opening vols, realized vol, flow rates, waypoint sizes and timings, risk limits...).
- `generateScenario(seed, templates)` uses `rng = createRng("scenario:" + seed)`. It (1) picks a template by weight, then (2) draws every ranged field. The output is a concrete scenario object (shape in §9). `buildTape` then uses a separate stream, `createRng("tape:" + seed)`, with forks per component.
- Changing templates, `index.json`, or generation logic changes what every seed means. That requires bumping `engineVersion` (§5.2).
- **Template library (M8):**
  - `CALM`: low realized vol, gentle true-vol drift, mostly noise flow.
  - `VOLSPIKE`: a flat stretch, then a jump in F at the spike waypoint; true ATM jumps +3 to +6 within a few steps (`waypoint1`), realized vol and order rate rise, then ATM fades to +0.5 to +2 above the open and holds there to the end.
  - `SKEWSHIFT`: ATM stays put while skew steepens by 1.5–3 points, then partly recovers; wider strike weighting so the wings trade.
  - `TREND`: a steady drift of ±3 to ±5 per year (direction drawn per seed with `choice`, §9.1), about a 4–6% move over the game.
  - `PICKOFF`: 80–90% informed flow with a larger start offset and true-vol swings.
  - `COMPETE`: a tighter, bigger competitor (base edge 0.30, size 15) with 4–6 aggressive episodes over 9 strikes.
  - All share F0 330–420, 45–75 trading days and the same risk limits (delta 25 contracts at $100 per breach step, vega $7,000 per vol point at $100 per step). Weights 20/16/14/22/12/16 give 14/17/18/16/18/17 of seeds 1–100.
- **Tuning (M8):** `tools/simulate.mjs` (with the bots in `tools/bots.mjs`, Node, no dependencies) plays all 100 seeds with three bots: do-nothing; a sensible bot that moves its vol toward one-sided customer fills (decayed, vega-weighted: a level signal shifts all six nodes at 3 vega-points per tick, and each node's own share of the flow, split by log-moneyness between neighboring nodes, bumps that node at 6 per tick) and hedges with futures in multiples of 10 (`round(|Δ|/10)·10`) when |Δ| > 80% of the limit; and a wrong-vol bot that shifts all six nodes by ± 3 (up on odd seeds, down on even) at step 0 and hedges like the sensible bot. It reports score distributions per template and checks: the sensible bot beats do-nothing on ≥ 80 seeds and wrong-vol on ≥ 95, and has the best median in every template; no seed is degenerate (sensible bot with 0 customer fills or |score| > $250k); the sensible bot's median penalty is 2–30% of its median |pnlTrue|; and do-nothing's median delta penalty is at least 20% of that. Exit code 1 on FAIL.
- The HUD shows the seed number. The scenario type and description are revealed on the Game Over screen (so the player has to read the market rather than the label). *Tunable if you'd rather show it up front.*

### 4.3 Actions
- Every player input (vol tick, edge/size change, pull/requote, hit/lift, futures trade, combo trade) becomes an **action** `{step, type, payload}`. One input can queue several actions (a whole-curve shift queues six `bumpVol`s); the UI trial-applies them together.
- Actions are **queued and applied at the start of the next step**, in the order they were made. This keeps `step()` deterministic and easy to test: `(seed, actions)` always produces the same game. Nothing about the action list is sent to the server.
- **Preview:** the board and controls render the engine's player state with the queued actions applied to a copy (`applyPlayerActions`), plus an "N queued" badge, so inputs show up immediately, even before Start. These are exactly the quotes the next step will use. The UI trial-applies each action before queueing it and drops malformed ones.

### 4.4 Game loop (UI side)
```
every 1000 ms, from Start until step N:
  actions = drainQueue()
  { state, events } = engine.step(state, actions)
  render(state, events)
  if state.step == numSteps: gameOver()
```

---

## 5. Scoring and leaderboard

### 5.1 Game Over score
At Game Over (after the final step):
```
pnlTrue       = cash
              + Σ option position · trueTheo(F[N], T(N), trueVol[N]) · multiplier
              + futures position · F[N] · multiplier   (futures cash already in `cash`)
deltaBreachSteps = number of steps where |Δ|    > deltaLimit
vegaBreachSteps  = number of steps where |Vega| > vegaLimit
penalty       = deltaPenaltyPerStep · deltaBreachSteps
              + vegaPenaltyPerStep  · vegaBreachSteps
score         = pnlTrue − penalty
```
- `N = numSteps`. `trueVol[N]` is the hidden end-of-game surface: the level of the last waypoint (or the start level with no waypoints), held to the end (§3.3.1).
- **Penalties count time in breach only**, not how far over the limit you are. Being 1 contract over costs the same per step as being 500 over. Breaches are checked once per step, after that step's fills and actions.
- The limits and per-step penalties come from the scenario template (ranged by seed if desired). Every M8 template uses `deltaLimit: 25` contracts, `vegaLimit: $7,000/vol pt`, `deltaPenaltyPerStep: $100`, `vegaPenaltyPerStep: $100`.
- **Counts:** `fills` = every player fill (customer, hit, combo, futures). `volume` = option contracts, `qty × Σ|ratio|` over option legs. `futuresVolume` = futures contracts, shown on its own line. `edgeCaptured` = Σ `edgeDollars` over all fills, futures included (§3.11).
- `pnlOwn` marks the final book at the player's own theo at `F[N]`, `T(N)`.
- The left Position panel shows live limit bars for Δ and Vega. The number is signed against a ± limit (`Δ +12.3 / ±25.0`, `Vega −$3,200 / ±$7,000`). The bar fill and colors use the magnitude (amber at 80%, red when breached). Each bar has "breached: X steps · −$Y". The bars use the same preview Greeks as the panel (§3.11); the breach count uses the engine's Greeks after each step.
- **The Game Over screen shows:**
  - scenario type and description, now revealed;
  - P&L at own theo vs **P&L at the true surface**;
  - the hidden true vol surface vs the player's final surface (a table of Opening / Yours / True vol at each of the six node strikes at `F[N]`, `T(N)`, plus a smile overlay), and the true ATM path over the game vs the player's ATM (their curve at K = F);
  - P&L over time at the player's own theo (recorded each step);
  - "Delta limit breached for X steps (X s) → −$…", and the same for vega;
  - final score, number of fills, volume, edge captured;
  - a name box + [Post score], [Play again (same seed)], [New random seed], and [View leaderboard].
  - It is an overlay with a × (or Esc) to close it and look at the final board; a [Results] button in the HUD reopens it. [Play again] resets in place to Ready; [New random seed] loads `/play` with a new random seed.

### 5.2 Leaderboard (super light)
**One table:**
```
scores(id, seed INT 1–100, name TEXT, score REAL, pnl_true REAL,
       penalty REAL, engine_version INT, created_at TIMESTAMP)
```
**Two endpoints:**
```
POST /api/scores        { seed, name, score, pnlTrue, penalty, engineVersion }
                        → { ok: true, rank }     (rank among best-per-name for that seed)
GET  /api/leaderboard?seed=42&limit=50
                        → [{ rank, name, score, pnlTrue, penalty, createdAt }]
```
- **Best run per name:** every posted run is stored, and the leaderboard shows each name's single best score for that seed. Names are matched case-insensitively after trimming. On ties, the earlier post ranks higher.
- **Retries are fine:** players can replay any seed and post as many times as they like.
- **Only basic input sanity**, to keep the data clean (not anti-cheat). Anything else gets a 400 with `{ ok: false, error }`:
  - the body must be a JSON object;
  - `seed` must be a JSON integer 1–100 (not a string, float or bool);
  - for `name`, control characters (Unicode `Cc`) and `< > & " '` are stripped, then the name is trimmed and must be 1–24 characters;
  - `score`, `pnlTrue` and `penalty` must be finite numbers (`NaN`, `±Infinity` and overflowing values are rejected);
  - `engineVersion` must equal the server's current version, otherwise "This game is out of date. Reload to play the current version.".
- The leaderboard only shows rows whose `engine_version` matches the current version, so old scores don't mix with a re-tuned game. The server's version is `ENGINE_VERSION` in `server/settings.py`, and a pytest test keeps it equal to `ENGINE_VERSION` in `public/js/engine/scenario.js`.
- `GET /api/leaderboard`: `seed` uses the same rule (400 otherwise); `limit` is an integer 1–100, default 50. `createdAt` is ISO-8601 UTC with milliseconds (`2026-11-30T23:17:09.790Z`).
- POST's `rank` is the name's position on that seed's best-per-name board after the post. A worse repost returns the name's existing rank.
- No live updates: the leaderboard page makes one request per load, per seed change and per [Refresh]. The seed is `?seed=` if valid, else the last seed played (`optmm.lastSeed`), else none: the page shows "Pick a seed" and makes no request. Rows matching the remembered name are highlighted.
- The client remembers the last name used (`optmm.lastName` in `localStorage`, in try/catch). On the Game Over screen each run can be posted once: Post is disabled after a successful post and comes back for the next game.
- When the server can't be reached (network error or HTTP 502/503/504), the client shows "Couldn't reach the server, retrying…" and retries after 1, 2, 4, 8, 15, 15 and 15 s (about 60 s), then gives up with an error.
- The `scores` table is created with `create_all` on the first API request in each process, so `/healthz` and static pages never touch the database.
- **D5: Storage (settled).** Neon free Postgres via SQLAlchemy in production, SQLite locally (the default `DATABASE_URL`).
  - Production reads `DATABASE_URL` from the Vercel project's environment variables. It must be Neon's **pooled** connection string, whose host has `-pooler` in it: `postgresql://user:pass@ep-xxx-pooler.<region>.aws.neon.tech/db?sslmode=require&channel_binding=require`.
  - Neon's pooler is PgBouncer in transaction mode, so the app uses no session state (`SET`, `LISTEN/NOTIFY`, SQL-level `PREPARE`, temp tables, session advisory locks).
  - The SQLAlchemy engine uses `poolclass=NullPool` for Postgres. A Vercel Function instance can be frozen between requests, so the app opens a connection per request and leaves pooling to Neon's pooler instead of holding connections that may have gone stale. It also passes `prepare_threshold=None`, which turns off psycopg's automatic server-side prepared statements behind the transaction-mode pooler.
  - Driver: psycopg 3 (`psycopg[binary]==3.3.9`) with `sqlalchemy==2.1.9`, both added in M7. With SQLAlchemy 2.1 a `postgresql://` URL selects psycopg 3. The app also rewrites `postgres://` to `postgresql://`.
  - The free tier suspends the database after 5 minutes idle and resumes it in a few hundred milliseconds on the next connection. Free projects don't expire.
  - Not Render Postgres: Render's free Postgres databases expire after 30 days.

---

## 6. UI layout (one screen, desktop first)

```
┌ HUD: Seed 42 · step 123/300 · clock · F 369.25 ▲ · DTE · r · L-click [10] R-click [1] [Reset layout][Start][Reset] ┐
├────────────────────┬──────────────────────────────────────────┬──────────────────────┤
│ ⠿ VOL SMILE        │ ⠿ OPTION BOARD (35%, scrolls, ATM ctr)   │ ⠿ FUTURES (12%)      │
│  tick · keys       │ Call side:  Θ Γ Vol Δ Bid Theo Ask       │ PSQ b/a · Pos · Δ    │
│  chart, nodes 1–6 ▲│ │ STRIKE │ T Pos │                       │ [Buy 10][Sell 10]    │
│                   ▼│ Put side:   Bid Theo Ask Δ Vega          ├──────────────────────┤
│ [▲]×6 node vols    ├──────────────────────────────────────────┤ ⠿ MARKET TRADES      │
│ [▼]×6 5ΔP … 5ΔC    │ ⠿ YOUR TRADES (40%)                      │                      │
│ Skew [▲][▼] tick   │                                          │                      │
├────────────────────┼──────────────────────────────────────────┼──────────────────────┤
│ ⠿ POSITION         │ ⠿ COMBOS (25%: click the bid to sell,    │ ⠿ F & ATM VOL        │
├────────────────────┤   the ask to buy)                        │                      │
│ ⠿ QUOTES           │                                          │                      │
└────────────────────┴──────────────────────────────────────────┴──────────────────────┘
```
- **Tile layout:** the nine panels (`smile`, `risk`, `controls`, `board`, `combos`, `futures`, `trades`, `ticker`, `history`) are tiles in columns. Each tile has a title bar; dragging it moves the tile above or below any other tile, or to the far left/right edge of the grid to start a new column (at most 4). An emptied column disappears. Dragging the gap between two columns or two tiles resizes them (minimum 10% width, 6% height). Tiles can't be closed. Sizes are fractions (`widthFr`, `heightFr`), so the layout scales with the window. Default columns: 30% (smile .54, risk .29, controls .17), 50% (board .35, trades .40, combos .25), 20% (futures .12, ticker .52, history .36). The layout is saved in `localStorage` under `optmm.layout.v2` (try/catch; the key moved from `optmm.layout` when the default changed, so every player got the new default once; a malformed or incomplete saved layout falls back to the default), and [Reset layout] in the HUD restores the default above. Pure model in `ui/layoutmodel.js` (tested), DOM in `ui/layout.js`.
- **Fits one laptop screen:** the default layout has no page scroll at a 1366×650 viewport (a 1366×768 laptop after browser chrome); panels scroll inside themselves. The top bar is 40 px on `/play`. Board quote sizes show in the Bid/Ask tooltips.
- Keyboard shortcuts: `1`–`6` raise vol nodes 1–6, `Shift+1`–`6` lower them, `↑`/`↓` shift the whole curve, `Esc` to pull all. There's no flatten key. The skew knob has no shortcut.
- **Futures tile:** two compact lines: `PSQ bid / ask · Pos N · Δ x`, then `[Buy 10] [Sell 10]` (fixed 10-lots, no qty box).
- **Click sizes:** two HUD inputs, L-click (default 10) and R-click (default 1), saved under `optmm.clickSizes`. Every tradable bid/ask (the competitor's cells on the board, and combo bids/asks) trades the left-click size on a left click and the right-click size on a right click (the context menu is suppressed on bid/ask cells). Clicking a bid sells; clicking an ask buys.
- **Combos window:** live resting combos only, with TTL in steps. Columns are label, your theo, bid, ask, size, Δ, Vega and Skew per spread (board units; Skew is points per 1.0 skew point of steepening, `spreadSkewPerSkewPt`, positive when the spread gains on skew ▲), and TTL. Clicking the bid queues `tradeCombo {side: "sell"}`, clicking the ask `tradeCombo {side: "buy"}`, with the click size. The bid cell turns red when bid ≥ your theo and the ask cell blue when ask ≤ your theo, using the preview vol. Optional flash (on by default) and sound (off) when a row newly lights. There is no spread ticket, click-to-build or saved-spread list.
- Display toggle: decimals vs eighths.
- **Top bar:** every page links to Leaderboard and Manual (from `/play` they open in a new tab so the game isn't lost). Pages share `/favicon.svg`.
- **Small screens:** below 1280 px wide, `/play` covers the game with a "Use a laptop" notice and a [Continue anyway] button (per page load). The other pages work at any width.
- **Accessibility:** `:focus-visible` outlines (gold on navy, navy on the silver top bar), `aria-label` on icon-only buttons (vol ▲/▼, whole-curve ▲/▼, skew ▲/▼, ×), a tooltip on every Greek and board column.
- **Debug overlay:** `/play?seed=N&debug=1` shows a fixed panel with true vs your vol at the six node strikes (and the difference) at the current step, plus a true-ATM vs your-ATM chart (`ui/debug.js`). Off by default, not linked anywhere, no anti-cheat.
- Colors follow psuquants.com and the exchange's dark navy theme.
- **Pages:**
  - `/` (landing): a big **[Start game]** button that picks a random seed 1–100, plus a "or enter seed: [ 42 ] [Go]" box, a five-step how-to-play summary linking to the manual, and a link to the leaderboard.
  - `/play?seed=42`: the game. With no seed, it picks a random one and rewrites the URL so the seed is shareable.
  - `/leaderboard?seed=42`: a seed picker (1–100) and the table.
  - `/manual`: quick start, every board column and Greek, the vol curve formula, matching rules, your own trades, Game Over scoring and keyboard shortcuts. The Game Over screen links to `/manual#scoring`.

---

## 7. Repo layout

The repo root is the project root.
```
./
├── CLAUDE.md
├── README.md
├── docs/
│   ├── SPEC.md                 ← this file
│   ├── MEETING_NOTES.md        ← how to run a game at a meeting
│   ├── website/                ← options.html tab page + instructions for the psuquants.com repo
│   └── milestones/M0…M8.md     ← one Claude Code prompt per milestone
├── public/                     ← static frontend (Vercel CDN; served at /)
│   ├── index.html  play.html  leaderboard.html  manual.html  favicon.svg
│   ├── css/style.css  play.css  manual.css
│   ├── js/
│   │   ├── engine/  prng.js seed.js scenario.js validate.js pricing.js volcurve.js nodecurve.js strikes.js state.js
│   │   │            hash.js market.js truevol.js flow.js competitor.js tape.js queue.js engine.js
│   │   │            matching.js positions.js trading.js spreads.js scoring.js
│   │   ├── ui/      board.js controls.js volnodes.js overrides.js riskpanel.js combos.js clicksizes.js charts.js hud.js
│   │   │            layout.js layoutmodel.js (tile grid: DOM / pure model)
│   │   │            orders.js (market-trades ticker) trades.js futures.js game.js seedpick.js gameover.js
│   │   │            postscore.js storage.js format.js debug.js
│   │   ├── api.js          ← postScore, getLeaderboard (retry with backoff)
│   │   ├── landing.js
│   │   ├── leaderboard.js
│   │   └── main.js
│   └── scenarios/
│       ├── index.json              ← ordered list of template ids
│       ├── templates/*.json        ← scenario types with {min,max} ranges
│       └── fixtures/board-test.json← one concrete scenario for M2 and tests
├── tests/js/                   ← node --test unit tests for engine (plus api.js retry logic)
├── tools/simulate.mjs  bots.mjs ← bot runner for tuning all 100 seeds (M8)
├── server/                     ← Python package; the Vercel Function
│   ├── __init__.py  app.py  settings.py  db.py  models.py  scores.py   ← db.py, models.py, scores.py added in M7
│   ├── requirements.txt        ← full local list (runtime + test)
│   └── tests/                  ← pytest
├── pyproject.toml              ← Vercel entrypoint, Python 3.14, runtime dependencies
└── vercel.json                 ← clean URLs, no-cache headers
```

---

## 8. Testing strategy
- **Engine (Node, `node --test`):** pricing against reference values, put-call parity (`C − P = DF·(F − K)`), finite-difference Greek checks, PRNG reproducibility, scenario generation (same seed → same scenario; all 100 seeds generate valid scenarios), tape determinism (same seed → identical hash; different seeds → different hashes), the six templates and `choice` fields, bot determinism (`tests/js/simulate.test.js`), true-vol end-state within its configured range of the opening surface for all 100 seeds, matching-rule cases, breach-step counting, and Game Over scoring arithmetic.
- **Server (pytest):** input validation, best-per-name ranking (case-insensitive, ties to the earlier post), engine-version filtering, rank returned from POST, database URL handling, and the server/JS engine-version sync.
- **Manual QA checklist per milestone** (in each milestone file).

---

## 9. Shapes

### 9.1 Scenario template (excerpt)
A field is either a fixed value or a range that the seed draws from: `{min, max}` or `{min, max, tick}`.
- A `tick` rounds the draw to that grid (min and max must be on it).
- `step` and `fromStep` ranges always draw whole numbers.
- Any other range without a tick stays a raw float.
- **Choice:** `{"choice": [a, b, …]}` picks one option uniformly per seed (one `rng.int` draw from the scenario stream), then resolves ranges inside it. TREND uses `"driftPerYear": {"choice": [{"min": -5, "max": -3}, {"min": 3, "max": 5}]}`. An empty or non-array choice throws.
- **Exception:** `flow.sizeDist` is a per-order distribution, so it is *not* resolved; it stays `{min, max}` and `tape.js` draws each order's size from it.
- Two-number arrays (`ttlSteps`, `episodeSteps`, `quoteDeltaBand`, `halfWidth`) are also per-event `[low, high]` ranges that stay as they are.

The full template files live in `public/scenarios/templates/`.
```json
{
  "id": "VOLSPIKE",
  "title": "Vol spike",
  "description": "A sharp move mid-game sends implied vol up, then it fades back.",
  "weight": 1,
  "underlying": { "symbol": "PSQ", "F0": { "min": 300, "max": 450, "tick": 0.25 }, "futuresTick": 0.25, "futuresHalfSpread": 0.25 },
  "options": { "strikeStepPct": 0.027, "numStrikes": 31, "optionTick": 0.05, "multiplier": 100 },
  "time": { "numSteps": 300, "daysAtStart": { "min": 30, "max": 90, "tick": 1 }, "daysPerStep": 0.01, "rate": 0.05 },
  "openVol": { "atm": { "min": 16, "max": 28, "tick": 0.1 }, "skew": { "min": -4, "max": -1.5, "tick": 0.1 }, "curv": { "min": 0.4, "max": 1.2, "tick": 0.05 } },
  "trueVolStartOffset": { "atm": 0.5, "skew": 0.2, "curv": 0.1 },
  "trueVolWaypoints": [
    { "step": { "min": 110, "max": 135 }, "dAtm": { "min": -0.3, "max": 0.3 } },
    { "step": { "min": 140, "max": 150 }, "dAtm": { "min": 3, "max": 6 }, "dSkew": { "min": -1.5, "max": -0.5 } },
    { "step": { "min": 220, "max": 260 }, "dAtm": { "min": 0.5, "max": 2 }, "dSkew": { "min": -0.5, "max": 0 } }
  ],
  "trueVolStepNoise": { "atm": 0.03, "skew": 0.01, "curv": 0.005 },
  "realizedVol": [ { "fromStep": 0, "volDecimal": { "min": 0.14, "max": 0.2 } }, { "fromStep": "waypoint1", "volDecimal": { "min": 0.26, "max": 0.36 } } ],
  "driftPerYear": 0,
  "jumps": [ { "step": "waypoint1", "pct": { "min": -0.035, "max": -0.015 } } ],
  "playerStart": { "edge": 0.25, "quoteSize": 20 },
  "volTickPts": 0.1,
  "flow": { "...": "see 9.2" },
  "competitor": { "baseEdge": 0.35, "aggressiveEdge": 0.15, "size": 10, "aggressiveEpisodes": 1, "episodeSteps": [15, 40], "episodeStrikes": 5, "quoteDeltaBand": [0.1, 0.9] },
  "restingCombos": { "perStep": 0.1, "ttlSteps": [10, 40], "halfWidth": [0.1, 0.5] },
  "risk": { "deltaLimit": 25, "vegaLimit": 7000, "deltaPenaltyPerStep": 100, "vegaPenaltyPerStep": 100 }
}
```
- Waypoint `dAtm`/`dSkew`/`dCurv` are offsets from the opening surface (missing ones default to 0).
- A step written as `"waypointN"` means "the resolved step of waypoint N" (0-based), so the jump and the realized-vol change land when the vol spike does.
- The end point is always the last waypoint's level, held from that waypoint to `numSteps` (the start level with no waypoints) (§3.3.1). There is no `trueVolEndNoise`.
- `realizedVol[].volDecimal` and `driftPerYear` are annualized decimals (0.18 = 18%); `jumps[].pct` is a fraction of F.
- **Strikes:** the strike step is `F0 × strikeStepPct` snapped to the nearest of {1, 2, 2.5, 5, 10, 20, 25, 50, 100}. The strikes are centered on F0 rounded to that step (exact halves round down, matching `atmStrike`), with `(numStrikes − 1)/2` steps on each side. `numStrikes` must be odd, and the lowest strike must be positive.

### 9.2 Concrete scenario (output of `generateScenario`)
Same structure with every range replaced by a number (except `flow.sizeDist`, §9.1), plus `seed`, `templateId`, `engineVersion`, resolved `options.strikeMin`, `options.strikeMax` and `options.strikeStep` (which `buildStrikes` turns into the strike list), and resolved waypoint steps. The template's `id` and `weight` are dropped. `generateScenario` runs `validateScenario` on the result. Flow block example:
```json
"flow": {
  "ordersPerStep": [ { "fromStep": 0, "rate": 0.6 }, { "fromStep": 152, "rate": 1.2 } ],
  "informedShare": 0.6, "informedAggression": 0.05, "noiseAggression": 0.40,
  "sizeDist": { "min": 5, "max": 50 },
  "spreadShare": 0.3,
  "spreadTypes": ["vertical", "butterfly", "riskReversal", "straddle"],
  "strikeWeighting": { "type": "gaussianDelta", "width": 0.25 },
  "otmShare": 0.8
}
```

---

## 10. Milestones (summary; full prompts in `docs/milestones/`)

| # | Milestone | Done when |
|---|-----------|-----------|
| M0 | Scaffold & deploy skeleton | Python server serves the site and `/healthz`, tests run, deploy skeleton works (built for Render; hosting moved to Vercel after M1) |
| M1 | Pricing core | Black-76, Greeks, vol curve, tick rounding, all tested in Node |
| M2 | Static option board | Full board renders from a fixture scenario, vol buttons reprice live |
| M3 | Seeds, scenarios, tape & clock | Seeds 1–100 → scenario → tape; random/custom seed start; clock plays it |
| M4 | Trading engine | Matching, fills, competitor, ticker, positions, P&L, Greeks, hedging |
| M5 | Combos & spread ticket | Combo panel, red/blue alerts, ticket, 3-click fill, saved spreads |
| M6 | Game Over & scoring | Breach-step penalties, true-surface mark, Game Over screen |
| M7 | Leaderboard | One table, two endpoints, post score with name, leaderboard page |
| M8 | Scenario library, polish, launch | Templates tuned across all 100 seeds, manual, psuquants.com tab, go-live |

---

## 11. Glossary
- **Theo:** model price from the player's vol curve. **True theo:** model price from the hidden true vol.
- **Opening surface:** the implied vol surface the game starts at; the end-of-game true surface is this plus noise.
- **Edge:** distance from theo to the quote; also the profit captured versus theo on a fill.
- **Vol node:** one of the six points of the player's vol curve, at a fixed delta (5/20/40Δ puts, 40/20/5Δ calls).
- **T Pos:** net position per strike (calls + puts).
- **Informed flow:** orders priced from the true vol, which pick off a wrong vol curve.
- **Breach steps:** the number of steps a limit was exceeded; penalties are per breach step.

---

## 12. Open decisions (confirm before the listed milestone)

No open decisions.

### Settled (no flatten, 10-lot futures, $100 penalties)
- **Flatten Δ is gone:** the button, the `F` key and the `flattenDelta` engine action (with `flattenQty` and `deltaAt`) are removed. `flattenDelta` is now an unknown action and throws (§3.10, §4.1).
- **Futures tile** is `PSQ bid / ask · Pos N · Δ x` over `[Buy 10] [Sell 10]`, with no qty box (§6).
- **Penalties:** every template now charges $100 per breach step for delta and for vega (was $500 / $200) (§4.2, §5.1, §9.1).
- **Bots:** the sensible and wrong-vol bots hedge with `tradeFutures` in multiples of 10 (`round(|Δ|/10)·10`) when |Δ| > 80% of the limit, like a player clicking Buy 10 / Sell 10.
- **Tuning bar relaxed** to fit the lower penalties: sensible beats do-nothing on ≥ 80 seeds (was 95; wrong-vol stays ≥ 95), and penalty share is 2–30% (was 5–30%). `tools/simulate.mjs` PASSes: 85 wins vs do-nothing, 99 vs wrong-vol, penalty share 0.028.
- `engineVersion` is **5**: scoring changed for every seed.

### Settled (true vol holds at the last waypoint)
- **The true end surface** is where the scenario leaves the market: the true path holds at the last waypoint's level (the start level with no waypoints) until `numSteps`, plus the usual non-accumulating jitter, and Game Over marks against that level (§3.3.1, §5.1). The random `open + endNoise` end anchor and `trueVolEndNoise` are gone from the templates, the fixture, validation and this spec. This replaces the v0.2 rule that the surface ends near the opening surface plus seeded noise.
- **Tuning:** `tools/simulate.mjs` still PASSes (sensible beats do-nothing on 98 seeds and wrong-vol on 99, penalty share 0.071). Sensible-bot medians fell in SKEWSHIFT (+8.8k → −6.8k), VOLSPIKE (−12.3k → −27.0k) and PICKOFF (−0.5k → −6.7k): its lag in following moved vol no longer gets bailed out by a snap back toward the open. The templates are unchanged.
- `engineVersion` is **4**: the true-vol path changed what every seed produces.

### Settled (signed bars, skew knob, layout v2)
- **Limit bars** show the signed Δ and Vega (explicit `+`) against a `±` limit. The fill still uses the magnitude (§5.1).
- **Skew knob** under the node buttons: own tick (default 0.10 skew points), ▲ = steeper put skew, no shortcut. Node bumps are `−s · x_i / 0.10` in the hidden curve's skew units, queued as six `bumpVol`s (§3.5).
- **Combos Skew column:** points per 1.0 skew point of steepening, per spread, positive when the spread gains on ▲ (§6).
- **Default layout v2:** Your trades sits under the board and is larger than it (board .35, trades .40, combos .25 in the middle column). The right column is futures .12, market trades .52, F & ATM vol .36. Saved under `optmm.layout.v2`, so old saved layouts reset once (§6).
- **Futures tile** compacted to two lines (§6).
- UI only: the tape, matching and scoring are unchanged, so `engineVersion` stays **3**.

### Settled (tile layout & click trading)
- **Spread ticket removed**, along with click-to-build (theo cells no longer react to clicks), saved spreads (`ui/ticket.js`, `ui/saved.js`) and customer "cust" rows in the Combos window. Resting combos are traded straight from the Combos window: bid = sell, ask = buy (§6). The engine helpers that only served them (`toggleCell`, `structureFromCells`, `recentSpreadOrders`) are gone.
- **Click sizes:** separate left- and right-click sizes (defaults 10 / 1) for board competitor cells and combos. Board hits no longer send the competitor's full size.
- **Vol controls:** ▲/▼ node buttons, plus a whole-curve shift (big chart arrows and ↑/↓), implemented as six `bumpVol` actions (§3.5).
- **Layout:** a snapping tile grid (columns of stacked tiles, drag to move, splitters to resize, up to 4 columns, saved per browser, Reset layout). This replaces the fixed three-column grid of "vol nodes & laptop layout".
- No engine output changed (the tape, matching and scoring are the same), so `engineVersion` stays **3**.

### Settled (vol nodes & laptop layout)
- **Player vol curve:** six delta nodes with PCHIP and linear wings replace ATM/skew/curv for the player (§3.5). The true curve stays quadratic. Node strikes use undiscounted forward delta at σref = mean of the two 40Δ nodes.
- **Controls:** 12 buttons under the smile (one shared tick; `volTickPts` replaces `volTicks` in templates), keys 1–6 / Shift+1–6. Q/A, W/S, E/D are gone.
- **Slope Greek removed** from board rows, spreads, positions and the risk panel.
- **No pause:** the Pause button and the Space shortcut are gone; Start runs the game to the end (§3.2). This replaces "Pause allowed" from v0.2.
- **Layout (§6):** fits a 1366×650 viewport with no page scroll; the smile and its buttons fill the top of the left column; the board shows ±7 strikes around ATM (scrolls, recenters when the ATM strike changes), without BidQ/AskQ, at 11 px.
- **Game Over and debug** compare yours vs true at the six node strikes.
- **Tuning:** the sensible bot uses a level signal plus per-node signals (§4.2); `tools/simulate.mjs` still PASSes (95 wins vs do-nothing, 100 vs wrong-vol, penalty share 0.071).
- `engineVersion` is **3**: the player curve and templates changed what a given action list produces.

### Settled (M8)
- **D6:** `ommsim.psuquants.com`, a CNAME at Namecheap (where psuquants.com's DNS lives) to the target Vercel shows under the project's Domains. A path on psuquants.com (`/ommsim` via a proxy rewrite) was considered and rejected: it needs every URL in the sim made relative and edits to the website's routing.
- **Templates:** the six types and weights in §4.2. VOLSPIKE gained a flat waypoint before the spike, so it spikes instead of ramping from step 0; its jump and regimes reference `waypoint1`. The generator supports `choice` fields (§9.1), used for TREND's drift sign.
- **Tuning bar** as in §4.2 (`tools/simulate.mjs` PASS). The |score| > $250k cap applies to the sensible bot only: the wrong-vol bot (3 vol points off all game) and do-nothing (up to $210k of penalties) lose more by design.
- **Risk limits:** delta 25 contracts at $500 per breach step, vega $7,000 per vol point at $200 per step, for every template.
- **UI:** top-bar nav, small-screen notice with [Continue anyway], focus styles, Greek tooltips, debug overlay (§6). System fonts stay; the psuquants.com look comes from the shared colors.
- **psuquants.com tab:** `docs/website/options.html` ("OMM Sim"), added to the website repo by hand (`docs/website/README.md`).
- `engineVersion` is **2**: templates, `index.json` and generation changed what every seed produces.

### Settled (v0.2)
- Seeds are 1–100, and a seed alone defines the scenario and everything in it.
- A new game uses a random seed by default; custom seed entry is available.
- Retries allowed; every run can be posted; the leaderboard shows each name's best score per seed.
- No anti-cheat of any kind; only basic input sanity on the server.
- The true vol surface drifts during the game and ends near the opening surface plus seeded noise; Game Over marks against that end surface.
- Penalties are per step in breach (time only), for the delta and vega limits.
- Pause allowed; no speed control.

### Settled (M0)
- D1: FastAPI + Uvicorn with the exchange's pins (fastapi 0.141.1, uvicorn[standard] 0.54.0, pytest 9.1.1, httpx2 2.13.1), Python 3.14 (`requires-python = "~=3.14.0"`; Vercel pins minor versions only).
- D2: plain HTML/CSS + native ES modules, no build step, no npm runtime dependencies.
- The repo root is the project root (no `options-mm/` wrapper).
- Theme: logo navy `#000b3d` page, silver gradient `#e9f0f3 → #a2a5ac` top bar with navy text, `#1800ad` primary buttons, other psuquants.com colors as needed. System fonts.
- Engine tests run with `node --test "tests/js/**/*.test.js"` (Node 24 rejects a bare directory argument).

### Settled (hosting move, after M1)
- D3: Vercel. `public/` (pages, CSS, JS, `public/scenarios/`) is served from the CDN with clean URLs and `Cache-Control: no-cache` (`vercel.json`). The FastAPI app is one Vercel Function (`pyproject.toml` `[tool.vercel] entrypoint = "server.app:app"`) handling `/api/*` and `/healthz`. Site and API share one origin, so no CORS is needed (`ALLOWED_ORIGINS` exists but is empty). Not Render, because a browser-only game should load instantly instead of waiting on a sleeping free service; the exchange stays on Render because it needs WebSockets.
- D5: Neon free Postgres via SQLAlchemy, using the pooled `DATABASE_URL` from the Vercel project's environment variables, `NullPool`, and psycopg 3 (added in M7). SQLite locally. Not Render Postgres, because its free databases expire after 30 days.

### Settled (M7)
- **Storage:** `sqlalchemy==2.1.9` + `psycopg[binary]==3.3.9`. Postgres uses `NullPool` and `prepare_threshold=None`, and `postgres://` is rewritten to `postgresql://`. Tables are created lazily on the first API request (§5.2).
- **Validation** as in §5.2: strict JSON integer seed; name stripped of `Cc` and `< > & " '`, then trimmed to 1–24 characters; finite numbers; an `engineVersion` that differs from the server's is rejected with "out of date". `limit` is 1–100.
- **Engine version:** `ENGINE_VERSION` in `server/settings.py`, kept equal to the JS constant by a test. It stays 1: M7 changes nothing a seed produces.
- **Client:** each run posts once; the last name and last seed are remembered; the leaderboard has no default seed without `?seed=` or a remembered seed; retries cover network errors and 502/503/504 for about 60 s (§5.2).

### Settled (M6)
- **Scoring** as in §5.1: breaches checked once per step after actions and fills (step 0 isn't checked), strictly over the limit, time in breach only. `pnlTrue` marks options at `trueVol[N]`, futures at `F[N]`. `score = pnlTrue − penalty`.
- **Counts:** fills include futures; volume counts option contracts by `|ratio|`, with futures volume apart; edge captured includes futures (§5.1).
- **Limit bars** live in the Position panel and use the preview Greeks (§5.1).
- **Game Over** is a closable overlay with an Opening / Yours / True vol table, three charts (smile, ATM path, P&L), and a disabled name box + [Post score] and [View leaderboard] until M7.
- `engineVersion` stays 1: the tape is unchanged and no scores are stored before M7.

### Settled (M5)
- **Resting combos:** live at steps `p … p+N−1`. `tradeCombo` fills against the step the player saw (like a hit), up to the remaining size. The remainder persists until the TTL ends (`comboUsed` in state and `stateHash`). Rejection is an `actionRejected` event (§3.10).
- **Ticket:** only resting combos are tradable; built or saved spreads are a pricing tool (§6).
- **Combo panel:** customer spread rows show the limit on its side, info only, for 10 steps. Greeks are per 1 spread in points (§6).
- **Click-to-build and saved spreads** as in §6: debit verticals, mixed-type recognition, per-seed saved list.
- **Spread labels** have one source, `spreads.js`. `flow.js` uses its constructors; the tape is bit-identical for all 100 seeds (checked by `tapeHash`), so `engineVersion` stays 1.

### Settled (M4)
- **Step order:** actions fill against the market the player saw at step s. Then the clock moves to s+1, the player reprices, the competitor switches to its step s+1 quotes, and the step s+1 orders match against both (§3.9, §4.1).
- **Depletion:** quote sizes (player and competitor) are used up within a step by fills and hits, and refresh every step (§3.9).
- **Hit/lift:** a click trades the competitor's full remaining size. A hit with nothing left, or a flatten with nothing to trade, gives `actionRejected`, not an error (§3.10).
- **Futures:** fill at the tick-rounded F ± half spread; marked at raw F; Flatten Δ trades `round(−delta)` (§3.10).
- **Greek keys** carry units (§3.11). `pnl` takes `multiplier` as a third argument.
- **Board:** the competitor's price replaces the player's (dimmed, italic, clickable) when it's strictly better, or when the player has no quote on that side. Fills flash the player's cell.
- **Right column:** the trade list includes customer fills, hits and futures trades, with theo at fill and edge in $. The market-trades ticker (which replaces M3's "Incoming orders") shows every option print plus grey "no trade" orders; futures trades appear only in the trade list. The futures box defaults to 10 contracts.
- **Position panel** uses the preview vol (§3.11).
- `engineVersion` stays 1: the tape is unchanged, matching is new, and no scores exist before M7.

### Settled (M3)
- **Templates and seeds:** `public/scenarios/index.json` was `["CALM", "VOLSPIKE"]`, both with weight 1 (M8 added the rest and tuned the mix). `engineVersion` stays 1, because no seed produced a game before M3.
- **Ranges:** ranges may carry a `tick`; step fields draw whole numbers; `flow.sizeDist` is exempt from resolution (§9.1).
- **Strikes:** the strike step snaps to a nice number, and the strikes are centered on F0 (§9.1).
- **Unit renames:** `realizedVol[].vol` → `volDecimal`, `drift` → `driftPerYear`.
- **True vol:** uniform start offset; end noise N(0, range/2) clipped to the range; independent per-step jitter, none at the endpoints (§3.3.1).
- **Order flow:** noise aggression is uniform in `[0, noiseAggression]`; single options are OTM with probability `otmShare`; single-option limits are floored at one tick (§3.8).
- **Competitor:** quotes a near-the-money delta band every step, with seeded aggressive episodes (§3.7).
- **New template fields:** `competitor.{aggressiveEdge, episodeSteps, episodeStrikes, quoteDeltaBand}`, `flow.otmShare`, `restingCombos.halfWidth`. Resting combos carry an `id` (§3.10).
- **Action queue:** the UI previews queued actions on the board, with an "N queued" badge (§4.3).
- **Pages:**
  - `/play` with no seed picks one and rewrites the URL with `history.replaceState`.
  - `/play` with an invalid seed shows an error with a link home and a "Play a random seed" button.
  - The landing page has [Start game], a seed box with inline validation, and a leaderboard link (the how-to-play summary is M8).
- **Clock and controls:** the HUD clock shows elapsed game time (`m:ss / 5:00`, `MS_PER_STEP = 1000` in `ui/game.js`). Space toggles pause. The clock stops at step N with "Finished" (the Game Over screen is M6).
- **Cross-browser determinism:** two tabs in the same browser are bit-identical. Different JS engines may differ in the last bit of `Math.exp`/`log`/`cos`, which could in principle flip a weighted choice; the odds (~1e-15 per draw) are too small to engineer around.

### Settled (M2)
- The M2 board fixture is `public/scenarios/fixtures/board-test.json`: F0 370, 31 strikes 220–520 by 10 (centered on F0), 60 trading days, r 5%, opening vol 21 / −3 / 0.8, edge 0.25, size 20. It has `seed: null`, `templateId: "BOARD_TEST"`, `engineVersion: 1`.
- Scenarios carry `volTicks: {atm, skew, curv}` (§3.5, §9.1).
- Per-strike overrides cover both sides of a strike. `pulled` is a global kill switch, and Requote leaves size-0 overrides in place. A bid that rounds to ≤ 0 is 0 with size 0. An edge below one tick is clamped to one tick (§3.6).
- The board shows per-contract Greeks in points (Δ, Γ, Vega per vol pt, Θ per day) and vol in vol points. The left panel uses §3.11's dollar units.
- `quoteBoard` takes `optionTick` as its last argument, and its fields carry units in their names (§4.1).

### Settled (M1)
- D4: 252 trading days per year. `T = days/252`, theta per trading day, GBM `Δt = daysPerStep/252`.
- D7: multiplier 100.
- Black-76 edge cases: discounted intrinsic, delta ±DF when ITM and 0 when OTM or at the money (§3.4).
- `roundToTick` "nearest" breaks exact half-ticks toward +∞. Eighths display rounds to the nearest eighth and reduces fractions.
- `atmStrike` ties go to the lower strike. Strikes come from `options.strikeMin/strikeMax/strikeStep`.
- Engine helpers throw on malformed input.
