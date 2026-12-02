# CLAUDE.md: PSU Quants Options Market-Making Simulator

## What this is
A browser game for PSU Quants members. A player market-makes options on one fictional futures contract: they set a vol curve, quote every strike, take fills from **scripted, seeded** order flow, hedge with futures, and get scored at Game Over on P&L marked against a hidden "true" vol surface, minus penalties for time spent over the delta and vega limits.

- **Seeds are 1–100.** A seed alone defines the whole game (scenario type, parameters, futures path, true-vol path, all order flow). Same seed means the same market for everyone, so ~20 club members can play seed 42 at a meeting and compare.
- A new game uses a **random seed** by default; players can enter a custom one.
- The **leaderboard is super light:** finish, type a name, post. One board per seed, showing each name's best score. Retries allowed. Nothing live. **No anti-cheat of any kind.**
- It lives at `ommsim.psuquants.com` (like exchange.psuquants.com) and is linked from the "OMM Sim" tab on psuquants.com.

**The full design is in `docs/SPEC.md`. Read it before any non-trivial change.** Milestone task prompts are in `docs/milestones/`.

## Architecture in one paragraph
All game logic runs **in the browser**. `public/js/engine/` is a pure, deterministic, DOM-free engine (seed → `generateScenario` → `buildTape` → `step(state, actions)`). `public/js/ui/` renders it. In production, Vercel's CDN serves everything in `public/` and the Python server (`server/`, one Vercel Function) only has `/healthz` and two endpoints: `POST /api/scores` and `GET /api/leaderboard?seed=`. Locally the same FastAPI app also serves `public/`. It never runs the simulation. No WebSockets, no rooms, no live updates.

## Stack
- Frontend: plain HTML/CSS + native ES modules, **no build step, no frameworks, no runtime npm dependencies**. Charts are hand-drawn on `<canvas>`.
- Engine tests: Node's built-in test runner (`node --test`). Node ≥ 20, dev-only.
- Server: Python 3.14 (`requires-python = "~=3.14.0"` in `pyproject.toml`), FastAPI + Uvicorn, with the same pins as the exchange (fastapi 0.141.1, uvicorn[standard] 0.54.0, pytest 9.1.1, httpx2 2.13.1). Runtime pins live in both `pyproject.toml` (what Vercel installs) and `server/requirements.txt` (local, plus test deps); a pytest test keeps them in sync. SQLAlchemy 2.1 + psycopg 3 store the leaderboard: SQLite locally, Neon Postgres in production (see SPEC §5.2, D5). The server's `ENGINE_VERSION` lives in `server/settings.py` and a test keeps it equal to the JS one.
- Styling: system fonts; logo navy `#000b3d` page, silver gradient `#e9f0f3 → #a2a5ac` top bar, `#1800ad` primary buttons, other psuquants.com colors as needed (variables in `public/css/style.css`).
- Deploy: Vercel. `public/` is served from the CDN (`vercel.json`: clean URLs, no-cache headers); the FastAPI app is one Vercel Function (`pyproject.toml` `[tool.vercel] entrypoint = "server.app:app"`) for `/api/*` and `/healthz`. Leaderboard database: Neon free Postgres via the pooled `DATABASE_URL` set in Vercel project settings. Custom domain `ommsim.psuquants.com` (CNAME at Namecheap).
- *(If a decision in SPEC §12 changes, update this section.)*
- Reference repos: the exchange ([PSU-Quants/psuquants-exchange](https://github.com/PSU-Quants/psuquants-exchange)) for server and static-file patterns, and psuquants.com ([PSU-Quants/website](https://github.com/PSU-Quants/website)) for colors and branding. If you have local clones, put their paths in your own `~/.claude/CLAUDE.md`, not here.

## Commands
```bash
# run locally from the repo root (serves public/ and the API at http://localhost:8000)
python -m venv server/.venv && source server/.venv/bin/activate && pip install -r server/requirements.txt
uvicorn server.app:app --reload --port 8000

# tests
node --test "tests/js/**/*.test.js"   # engine (repo root; a bare directory argument fails on Node 24)
cd server && pytest -q         # server
node tools/simulate.mjs        # bot tuning report for all 100 seeds (rerun after any template change)
```

## Hard rules
1. **Determinism is sacred.** Never use `Math.random`, `Date.now()`, or anything time- or environment-dependent inside `public/js/engine/`. All randomness comes from `prng.js`, seeded from the seed number. (The UI may use `Math.random` only to pick a random seed 1–100.)
2. **Nothing the market does depends on the player.** `generateScenario(seed)` and `buildTape(scenario, seed)` run once, up front, with no access to player state.
3. **Actions apply only at step boundaries**, in queue order. Every player input goes through the action queue, which keeps `step()` deterministic and testable.
4. **The engine is pure.** No DOM, no `window`, no `fetch` in `public/js/engine/`. Engine modules must import cleanly under Node.
5. **Units:** vol params are in vol points (21.0 = 21%); `T` is in years (trading days/252, `tYearsFromDays`); vega is $ per vol point; prices are decimal internally, with eighths for display only; dollar values = points × `multiplier`.
6. **Bump `engineVersion`** whenever a change would alter what any seed produces (templates, `public/scenarios/index.json`, generation, tape, matching, or scoring), and say so in the commit message. The leaderboard only shows scores from the current version.
7. **Don't add anti-cheat.** No score verification, action-log uploads, rate limits, or attempt limits. Server validation is basic input sanity only (SPEC §5.2).
8. Keep files small and focused (UI modules under ~300 lines). Prefer clear names over cleverness.
9. Don't add dependencies (npm or pip) without asking first.
10. **No comments or docstrings** in code files: code only. Put units in names instead wherever a unit could be ambiguous (`tYears`, `volDecimal`, `curvePts`, `vegaPerVolPt`, `thetaPerDay`), and cover each unit with a test (rule 5).

## Workflow for Claude Code
- Work **one milestone at a time** from `docs/milestones/`. Don't build features from later milestones.
- Start each milestone in plan mode: restate the goal, list the files you'll touch, and flag anything in the spec that's ambiguous. **Ask instead of assuming** when the spec doesn't answer something.
- Write or extend tests alongside the code. A milestone is done only when its acceptance criteria pass and `node --test` and `pytest` are both green.
- At the end of a milestone, update the "Status" section below and list any spec changes you made.

## Status
- [x] M0 Scaffold & deploy skeleton
- [x] M1 Pricing core
- [x] M2 Static option board
- [x] M3 Seeds, scenarios, tape & clock
- [x] M4 Trading engine (spec changes: SPEC §3.9 details, §3.10 hit size / futures price / flatten, §3.11 unit-named Greek keys and edge captured, §4.1 matching / positions / trading / engine, §7, "Settled (M4)")
- [x] M5 Combos & spread ticket (spec changes: SPEC §3.10 resting combo TTL / `tradeCombo` / leg prices, §4.1 `spreads.js`, `liveCombos`, `recentSpreadOrders`, `comboUsed`, event `source`/`counterparty`/`kind`, §6 click-to-build, combo panel, ticket and saved spreads, §7 `ui/saved.js`, "Settled (M5)")
- [x] M6 Game Over & scoring (spec changes: SPEC §4.1 engine state `breaches`/`tally`/`gameOver`, step 6, `scoring.js` API, §5.1 counts, `pnlOwn`, limit bars in the Position panel, Game Over overlay behavior and vol table, "Settled (M6)")
- [x] M7 Leaderboard (spec changes: SPEC §5.2 validation details, rank, `limit`, `createdAt`, client storage keys, post once per run, retry schedule, lazy `create_all`, D5 `prepare_threshold`/driver pins, §7 new files, §8 server tests, "Settled (M7)")
- [x] M8 Scenario library, polish, launch (spec changes: SPEC §1 subdomain, §4.2 template library and tuning bar, §5.1 limits, §6 top bar / small screens / accessibility / debug overlay / pages, §7 new files, §8, §9.1 `choice` and VOLSPIKE excerpt, D6 and "Settled (M8)"; `engineVersion` 2)
- [x] Post-launch: 6-node vol curve, no pause, laptop layout (spec changes: SPEC §3.2 no pause, §3.5 player node curve, §3.11 no Slope, §4.1 `nodecurve.js` / `initPlayerState(scenario, tYears)` / `bumpVol {node}`, §4.2 bots, §4.3–4.4, §5.1 Game Over table, §6 layout and keys, §7, §9.1 `volTickPts`, §11, "Settled (vol nodes & laptop layout)"; `engineVersion` 3)
- [x] Post-launch: tile layout & click trading: ▲/▼ vol buttons + whole-curve shift, spread ticket removed (combos traded by clicking bid/ask), left/right click sizes, drag/resize tile grid (spec changes: SPEC §3.5 whole-curve shift, §3.10 click sizes and combo trading, §4.1 dropped `toggleCell`/`structureFromCells`/`recentSpreadOrders`, §4.3, §6 layout / keys / click sizes / Combos window, §7, "Settled (tile layout & click trading)"; `engineVersion` unchanged at 3)
- [x] Post-launch: signed limit bars, skew knob (own tick, ▲ = steeper put skew, hidden-curve skew units) + Combos Skew column, layout v2 (Your trades under the board, compact Futures, `optmm.layout.v2`) (spec changes: SPEC §3.5 skew knob, §4.1 `steepenNodeBumpsPts` / `steepenVolShiftPtsByStrike` / `spreadSkewPerSkewPt`, §5.1 signed limit bars, §6 layout / futures tile / Combos Skew / accessibility, "Settled (signed bars, skew knob, layout v2)"; `engineVersion` unchanged at 3)
- [x] Post-launch: true vol holds at the last waypoint (Game Over marks where the scenario left the market; `trueVolEndNoise` removed) (spec changes: SPEC §3.3.1 End, §4.2 template list and VOLSPIKE, §5.1 `trueVol[N]`, §9.1 excerpt and end-point note, "Settled (true vol holds at the last waypoint)"; `engineVersion` 4)
- [x] Post-launch: Flatten Δ removed (button, `F` key, `flattenDelta` action), futures tile is just Buy 10 / Sell 10, breach penalties $100/step for delta and vega, bots hedge in 10-lots, tuning bar relaxed (spec changes: SPEC §3.10 futures hedge, §4.1 `trading.js` API and fill sources, §4.2 risk limits / tuning bot and bar, §5.1 penalties, §6 layout / keys / futures tile, §9.1 excerpt, "Settled (no flatten, 10-lot futures, $100 penalties)"; `engineVersion` 5)
