# M5: Combos & spread ticket

> Paste the prompt below into Claude Code from the repo root.

---

Read `CLAUDE.md` and `docs/SPEC.md` §3.8 to §3.10 and §6. We're doing **Milestone M5 only**.

**Goal:** the combo panel and spread ticket from the Akuna sim. The player sees spreads with their theo and the best market around them, gets red/blue alerts when a market crosses their theo, and can trade spreads quickly.

**Build:**
1. `public/js/engine/spreads.js`: spread definitions and helpers.
   - Constructors: `vertical(type, K1, K2)`, `butterfly(type, K1, K2, K3)`, `riskReversal(Kput, Kcall)`, `straddle(K)`, `strangle(Kput, Kcall)`, plus a generic `custom(legs)`.
   - `spreadTheo(spread, board)` and `spreadGreeks(spread, board)`.
   - `spreadLabel(spread)` (e.g. "C 370/380/390 fly").
2. A combo panel listing:
   - live resting combo quotes from the tape (SPEC §3.10) with their TTL, plus spreads from recent customer orders;
   - columns: label, your theo, best bid, best ask, size, Δ, Vega;
   - **red** when bid ≥ your theo, **blue** when ask ≤ your theo (the Akuna convention), with an optional subtle sound/flash toggle.
3. A spread ticket: legs (strike, type, ratio), qty, side, price, and a [Trade] button. Trading a resting combo quote is a queued action `tradeCombo {comboId, side, qty}` that fills at the quoted price if the quote is still live at the next step; otherwise it's rejected with a message. Add a "Clear" button.
4. Click-to-build: clicking theo cells on the board adds legs. 1 click = single option, 2 = vertical, 3 = butterfly 1:−2:1 on the same type (SPEC §6). Clicking a selected cell again removes it.
5. Saved spreads: a "Save" button stores the current ticket structure; the last 7 show as quick buttons and persist in `localStorage` (wrapped in try/catch).
6. Customer spread orders (from M4 matching) appear in the ticker with their spread label.

**Tests:**
- Spread theo = Σ ratio · leg theo; Greeks likewise.
- Red/blue classification, including the equality cases.
- The `tradeCombo` lifecycle: fills while live, rejected after TTL, deterministic under replay.
- Click-to-build produces the right structures and ratios.

**Acceptance criteria:** resting combos appear, flash red/blue as your vol changes, and can be traded from the ticket; saved spreads survive a page reload; all tests green.

**Don't:** build scoring or the leaderboard.
