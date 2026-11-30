# M6: Game Over & scoring

> Paste the prompt below into Claude Code from the repo root.

---

Read `CLAUDE.md` and `docs/SPEC.md` §3.3.1, §3.11, §5.1. We're doing **Milestone M6 only**.

**Goal:** every game ends with a Game Over screen. The final P&L is marked against the hidden **true** vol surface at the last step, and there are explicit penalties for **how long** the delta and vega limits were breached.

**Build:**
1. `public/js/engine/scoring.js`
   - `updateBreaches(breachState, greeks, risk)` is called once per step, **after** that step's actions and fills. It increments `deltaBreachSteps` when |Δ| > `deltaLimit` and `vegaBreachSteps` when |Vega| > `vegaLimit`. **Time in breach only**: being far over the limit costs the same per step as being just over.
   - `finalScore(state, tape, scenario)` → `{ pnlOwn, pnlTrue, deltaBreachSteps, vegaBreachSteps, penaltyDelta, penaltyVega, penalty, score, fills, volume, edgeCaptured }`, implementing SPEC §5.1 exactly. `pnlTrue` marks every option at Black-76 using `F[N]`, `T(N)` and **`trueVol[N]`** (the hidden end surface = opening implied vol plus seeded noise), with futures at `F[N]`. `score = pnlTrue − penalty`.
2. Engine: call `updateBreaches` inside `step`, stop at `numSteps`, and set `state.gameOver = true`.
3. HUD: limit bars for |Δ| vs `deltaLimit` and |Vega| vs `vegaLimit` (amber at 80%, red when breached). Under each, show "breached: X steps · −$Y".
4. `public/js/ui/gameover.js`: a Game Over overlay with
   - the **scenario type and description, now revealed**;
   - a score breakdown: P&L at own theo, P&L at true surface, delta breach steps → penalty, vega breach steps → penalty, **final score**;
   - a "Your vol vs true vol" section: final ATM/skew/curv (yours vs true), a smile overlay chart (yours vs true at the final step), and a chart of the true ATM path over the game vs your ATM;
   - counts: fills, volume, edge captured;
   - buttons: [Play again (same seed)], [New random seed], [View leaderboard] (disabled until M7). Leave a placeholder for the M7 name box + [Post score].
5. P&L-over-time chart on the Game Over screen (own theo, recorded each step).

**Tests:**
- Breach counting on hand-built Greek sequences: exactly-at-limit doesn't count; a large breach counts once per step, the same as a small one.
- `finalScore` for a small known portfolio vs a hand calculation, including the true-surface mark using `trueVol[N]` (not the player's vol, and not `trueVol[0]`).
- Same seed + same action list → identical `finalScore`.
- Scoring a "do nothing" game (no quotes, no trades) gives score 0.

**Acceptance criteria:** a full 300-step game ends cleanly on the Game Over screen with a correct breakdown; the true surface shown at Game Over is near the opening surface; deliberately sitting over the delta limit for 30 steps shows exactly 30 breach steps and the right penalty; all tests green.

**Don't:** build server endpoints yet.
