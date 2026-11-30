# M4: Trading engine

> Paste the prompt below into Claude Code from the repo root.

---

Read `CLAUDE.md` and `docs/SPEC.md` §3.6 to §3.11 and §4.3. We're doing **Milestone M4 only**.

**Goal:** the market comes alive. Customer orders match against the player's quotes and the competitor's quotes, and the player accumulates positions, P&L and Greeks. The player can hedge with futures and hit/lift the competitor.

**Build (engine, pure):**
1. `matching.js`: `matchOrder(order, playerQuotes, competitorQuotes)` → fills, implementing SPEC §3.9 exactly. That covers single options and spreads (leg-by-leg prices, size = min over legs of floor(size/|ratio|)), player priority on ties, partial fills, the remainder to the other side, and "no trade" when nothing crosses.
2. `positions.js`: `applyFill(positions, fill, multiplier)`, which updates per-instrument position and cash. `aggregateGreeks(positions, quoteBoardRows, F, multiplier)` → `{ delta, gamma, dollarGamma, vega, slope, theta }` in the units from SPEC §3.11. Delta is in futures-equivalent contracts and includes the futures position. `pnl(positions, marks)`.
3. Extend `engine.step`: apply queued actions → reprice → match this step's orders in tape order → update competitor quotes → recompute Greeks → emit events (`fill`, `marketTrade`, `noTrade`).
4. New player actions: `hitCompetitor {strike, type, side, size}`, `tradeFutures {side, qty}`, `flattenDelta` (rounds to the nearest whole contract). Futures trade at `F ± futuresHalfSpread`.

**Build (UI):**
5. Board: show the T Pos column (net calls + puts per strike, with a tooltip for the split). Show competitor prices where they're better than the player's, dimming the player's cell. Clicking a competitor price trades it (queued action). Flash a cell when the player gets filled there.
6. Right column: a trade list (your fills: time, instrument, side, qty, price, theo at fill, edge captured) and a market-trades ticker (all prints, including competitor fills and "no trade" orders in grey).
7. Positions panel shows live Greeks and P&L at own theo (SPEC §3.11).
8. A futures box with qty, Buy, Sell, and Flatten Δ (`F` key).

**Tests:**
- Matching: a table of cases covering buy/sell, player better, competitor better, tie, partial fill with remainder, no cross, spread with ratios (butterfly 1:−2:1), and a spread where the competitor doesn't quote every leg.
- Positions: cash and position bookkeeping, P&L at a known mark, and delta including futures.
- Greek aggregation vs a hand-computed small portfolio.
- Replay determinism still holds with trading actions in the action list.
- A "wrong vol" scenario test: with the player's ATM 2 vol points below the true vol and informed share = 1, the player's net call+put position ends **short** (they keep getting lifted). This checks that the teaching signal works.

**Acceptance criteria:** playing a CALM-type seed for 2 minutes produces a believable trickle of fills, mostly noise flow at your edge; dropping your vol well below true vol makes you get lifted repeatedly; Flatten Δ brings delta within ±0.5; all tests green.

**Don't:** build the combo panel, spread ticket, scoring, or leaderboard.
