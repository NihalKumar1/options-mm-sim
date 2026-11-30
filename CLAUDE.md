# CLAUDE.md: PSU Quants Options Market-Making Simulator

## What this is
A browser game for PSU Quants members. A player market-makes options on one fictional futures contract: they set a vol curve, quote every strike, take fills from **scripted, seeded** order flow, hedge with futures, and get scored at Game Over on P&L marked against a hidden "true" vol surface, minus penalties for time spent over the delta and vega limits.

- **Seeds are 1–100.** A seed alone defines the whole game (scenario type, parameters, futures path, true-vol path, all order flow). Same seed means the same market for everyone, so ~20 club members can play seed 42 at a meeting and compare.
- A new game uses a **random seed** by default; players can enter a custom one.
- The **leaderboard is super light:** finish, type a name, post. One board per seed, showing each name's best score. Retries allowed. Nothing live. **No anti-cheat of any kind.**
- It will live at its own subdomain (like exchange.psuquants.com) and be linked from psuquants.com.

**The full design is in `docs/SPEC.md`. Read it before any non-trivial change.** Milestone task prompts are in `docs/milestones/`.

## Architecture in one paragraph
All game logic runs **in the browser**. `web/js/engine/` is a pure, deterministic, DOM-free engine (seed → `generateScenario` → `buildTape` → `step(state, actions)`). `web/js/ui/` renders it. The Python server (`server/`) only serves static files and two endpoints: `POST /api/scores` and `GET /api/leaderboard?seed=`. It never runs the simulation. No WebSockets, no rooms, no live updates.

## Stack
- Frontend: plain HTML/CSS + native ES modules, **no build step, no frameworks, no runtime npm dependencies**. Charts are hand-drawn on `<canvas>`.
- Engine tests: Node's built-in test runner (`node --test`). Node ≥ 20, dev-only.
- Server: Python 3.14 (Render pins 3.14.4), FastAPI + Uvicorn, with the same pins as the exchange (fastapi 0.141.1, uvicorn[standard] 0.54.0, pytest 9.1.1, httpx2 2.13.1). SQLAlchemy arrives in M7: SQLite locally, Postgres in production (see SPEC §5.2, D5).
- Styling: system fonts; logo navy `#000b3d` page, silver gradient `#e9f0f3 → #a2a5ac` top bar, `#1800ad` primary buttons, other psuquants.com colors as needed (variables in `web/css/style.css`).
- Deploy: Render (`render.yaml`), one web service serving static files and the API.
- *(If a decision in SPEC §12 changes, update this section.)*
- Reference repos: the exchange ([PSU-Quants/psuquants-exchange](https://github.com/PSU-Quants/psuquants-exchange)) for server and static-file patterns, and psuquants.com ([PSU-Quants/website](https://github.com/PSU-Quants/website)) for colors and branding. If you have local clones, put their paths in your own `~/.claude/CLAUDE.md`, not here.

## Commands
```bash
# run locally (serves web/ at http://localhost:8000)
cd server && python -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt
uvicorn app:app --reload --port 8000

# tests
node --test "tests/js/**/*.test.js"   # engine (repo root; a bare directory argument fails on Node 24)
cd server && pytest -q         # server
```

## Hard rules
1. **Determinism is sacred.** Never use `Math.random`, `Date.now()`, or anything time- or environment-dependent inside `web/js/engine/`. All randomness comes from `prng.js`, seeded from the seed number. (The UI may use `Math.random` only to pick a random seed 1–100.)
2. **Nothing the market does depends on the player.** `generateScenario(seed)` and `buildTape(scenario, seed)` run once, up front, with no access to player state.
3. **Actions apply only at step boundaries**, in queue order. Every player input goes through the action queue, which keeps `step()` deterministic and testable.
4. **The engine is pure.** No DOM, no `window`, no `fetch` in `web/js/engine/`. Engine modules must import cleanly under Node.
5. **Units:** vol params are in vol points (21.0 = 21%); `T` is in years (trading days/252, `tYearsFromDays`); vega is $ per vol point; prices are decimal internally, with eighths for display only; dollar values = points × `multiplier`.
6. **Bump `engineVersion`** whenever a change would alter what any seed produces (templates, `scenarios/index.json`, generation, tape, matching, or scoring), and say so in the commit message. The leaderboard only shows scores from the current version.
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
- [ ] M2 Static option board
- [ ] M3 Seeds, scenarios, tape & clock
- [ ] M4 Trading engine
- [ ] M5 Combos & spread ticket
- [ ] M6 Game Over & scoring
- [ ] M7 Leaderboard
- [ ] M8 Scenario library, polish, launch
