# M0: Scaffold & deploy skeleton

Hosting later moved to Vercel + Neon; see SPEC §2 and §12.

> Paste the prompt below into Claude Code (VS Code) from the repo root.

---

Read `CLAUDE.md` and `docs/SPEC.md` (§2, §7, §12) first. We're doing **Milestone M0 only**.

**Goal:** an empty-but-deployable project skeleton matching the repo layout in SPEC §7.

**Before writing code**, confirm decisions D1 to D3 with me (Python framework, frontend tooling, hosting layout). Show me the proposed defaults from SPEC §12 and wait for my answer.

**Build:**
1. Folder structure from SPEC §7, with placeholder files where needed (e.g. empty engine modules that export nothing yet).
2. `server/app.py`: a FastAPI app that
   - serves `web/` as static files at `/`, with `index.html`, `play.html`, `leaderboard.html` and `manual.html` reachable at `/`, `/play`, `/leaderboard` and `/manual`;
   - serves the `scenarios/` folder read-only at `/scenarios/...` (index, templates, fixtures);
   - has `GET /healthz` returning `ok`;
   - reads settings (DB URL, allowed origins) from env vars via `settings.py`.
3. `server/requirements.txt` with pinned versions; `server/tests/test_health.py`.
4. `web/index.html`: a minimal landing page with the title "PSU Quants Options MM" and a dark navy theme roughly matching exchange.psuquants.com. `web/css/style.css` sets up CSS variables for colors and fonts.
5. `tests/js/smoke.test.js`: imports every engine module under Node, to prove they're DOM-free.
6. `render.yaml` for one Python web service (start command `uvicorn app:app --host 0.0.0.0 --port $PORT`, root `server/`), or two services if I chose that in D3.
7. `README.md`: how to run locally, run tests, and deploy.
8. `.gitignore` (venv, `__pycache__`, `.env`, `*.sqlite`).

**Acceptance criteria:**
- `uvicorn app:app --reload` serves the landing page at http://localhost:8000 and `/healthz` returns `ok`.
- `pytest -q` and `node --test "tests/js/**/*.test.js"` both pass.
- No npm runtime dependencies; no frontend build step (unless I picked otherwise in D2).

**Don't:** implement any pricing, UI, or game logic yet.

When done: tick M0 in the CLAUDE.md Status section and summarize what I need to do on Render (create service, set env vars, add custom domain later in M8).
