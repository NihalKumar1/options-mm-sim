# M2: Static option board

> Paste the prompt below into Claude Code from the repo root.

---

Read `CLAUDE.md` and `docs/SPEC.md` §3.5, §3.6, §3.11, §6. We're doing **Milestone M2 only**.

**Goal:** `/play` renders the full option board for a scenario at a fixed future price (no clock yet), and the vol/edge/size controls reprice it live.

**Build:**
1. `public/scenarios/fixtures/board-test.json`: one **concrete** scenario (SPEC §9.2 shape, every range already resolved to a number). Fields used later can be filled with sensible values now. Seed-driven scenario generation comes in M3.
2. `public/js/engine/state.js`: `initPlayerState(scenario)` → `{ volParams, edge, edgeOverrides, quoteSize, sizeOverrides, pulled }`, plus pure `quoteBoard(playerState, F, tYears, r, strikes, optionTick)` → per-strike rows `{ strike, call: {theo, bid, ask, bidSize, askSize, delta, gamma, vegaPerVolPt, thetaPerDay, volPts}, put: {...} }`, using M1's functions and SPEC §3.6 rounding, and `applyAction(playerState, action, optionTick)` for the player-control actions.
3. `public/js/ui/board.js`: renders the board as a table (call columns | STRIKE | T Pos | put columns, per SPEC §6). Highlight the ATM row. Mark quoted cells "on" (the white cell in the Akuna sim), and show a 0 or empty T Pos for now. Update cells in place with minimal DOM work instead of re-rendering the whole table each time.
4. `public/js/ui/controls.js`: ATM/Skew/Curv ▲▼ buttons with tick sizes from the scenario, editable tick-size inputs, global edge and size inputs, per-strike override on right-click or a small edit popover, Pull-all and Requote, and a decimal ↔ eighths toggle. Keyboard shortcuts from SPEC §6 (except Space/F, which come later).
5. `public/js/ui/riskpanel.js`: the left panel showing Δ, Γ, $Γ, Vega, Slope, Θ, P&L, all zero for now but wired to a `positions` object.
6. A small vol-smile canvas showing the player's curve across strikes (`public/js/ui/charts.js`).
7. `public/js/main.js`: loads the scenario JSON, builds state, wires the UI. For now **controls call a reprice function directly**; in M3 they'll go through the action queue. Keep that seam obvious (e.g. a single `dispatch(action)` function that currently applies immediately).

**Acceptance criteria:**
- Loading `/play` (using the fixture for now) shows 31 strikes (or whatever the scenario defines) with sensible theos/Greeks. The ATM call and put theos are about equal when K ≈ F.
- Clicking ATM ▲ raises every option's theo, and the smile chart updates. Skew ▲ makes OTM puts cheaper and OTM calls dearer (SPEC §3.5 sign convention; explain it in the UI tooltip).
- Edge/size changes show up in bid/ask/size, and Pull-all blanks the quotes.
- The eighths toggle changes display only.
- Unit tests for `quoteBoard` (rounding, floors at 0, pulled strikes).

**Don't:** add a clock, flow, fills, or a server API.
