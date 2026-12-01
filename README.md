# PSU Quants Options MM

A browser game for PSU Quants members: market-make options on one fictional futures contract, take fills from scripted seeded order flow, hedge, and get scored at Game Over. The full design is in [docs/SPEC.md](docs/SPEC.md).

All game logic runs in the browser (`public/js/engine/`). In production, Vercel serves everything in `public/` from its CDN, and the FastAPI app in `server/` runs as one Vercel Function for `/healthz` and the leaderboard API (`POST /api/scores`, `GET /api/leaderboard`). Locally, the same FastAPI app serves the whole site.

## Requirements
- Python 3.14
- Node 20 or newer, for engine tests only. There are no npm dependencies and no build step.

## Run locally
Run these from the repo root.

bash:
```bash
python -m venv server/.venv
source server/.venv/bin/activate        # Windows Git Bash: source server/.venv/Scripts/activate
pip install -r server/requirements.txt
uvicorn server.app:app --reload --port 8000
```

PowerShell:
```powershell
python -m venv server\.venv
server\.venv\Scripts\Activate.ps1
pip install -r server\requirements.txt
uvicorn server.app:app --reload --port 8000
```

Open http://localhost:8000. The routes are:

| Path | Serves |
|------|--------|
| `/` | `public/index.html` |
| `/play` | `public/play.html` |
| `/leaderboard` | `public/leaderboard.html` |
| `/manual` | `public/manual.html` |
| `/css/...`, `/js/...` | files under `public/` |
| `/scenarios/...` | files under `public/scenarios/` (read-only) |
| `/healthz` | `ok` |
| `POST /api/scores` | post a score `{seed, name, score, pnlTrue, penalty, engineVersion}` → `{ok, rank}` |
| `GET /api/leaderboard?seed=N&limit=50` | each name's best score on seed N, for the current engine version |

Vercel serves the same paths in production: `vercel.json` turns on clean URLs (`/play` serves `play.html`) and sets `Cache-Control: no-cache` everywhere.

Optional: to test the production routing locally (CDN for `public/`, the function for the rest), install the Vercel CLI and run `vercel dev` from the repo root. It's not needed for normal development.

### Settings (environment variables)
| Variable | Default | Used for |
|----------|---------|----------|
| `DATABASE_URL` | `sqlite:///./options-mm.sqlite` | leaderboard storage; on Vercel, Neon's pooled connection string. The `scores` table is created on the first API request. |
| `ALLOWED_ORIGINS` | empty | comma-separated CORS origins; leave empty, since the site and API share one origin |
| `VERCEL` | unset | set by Vercel; when set, FastAPI stops serving `public/` because the CDN does |

## Tests
From the repo root:
```bash
node --test "tests/js/**/*.test.js"
```

From `server/` with the venv active:
```bash
pytest -q
```

## Deploy (Vercel)
Vercel reads `vercel.json` (clean URLs, cache headers) and `pyproject.toml` (Python 3.14, runtime dependencies, and the FastAPI entrypoint `server.app:app`). These steps are done by hand:

1. Go to https://vercel.com/new and import the GitHub repo. Leave the root directory as the repo root and accept the detected settings.
2. In the project's **Settings → Environment Variables**, make sure "Enable access to System Environment Variables" is checked. The app uses `VERCEL` to know it's running on Vercel.
3. After the first deploy, check that `https://<project>.vercel.app/healthz` returns `ok`, and that `/play` loads the play page (clean URLs) with `cache-control: no-cache`.
4. Every pull request gets its own preview URL. Pushes to `master` deploy to production.
5. Leaderboard database: create a free Neon Postgres project and set `DATABASE_URL` in the Vercel project's **Settings → Environment Variables** to Neon's **pooled** connection string (the host contains `-pooler`, ending in `?sslmode=require&channel_binding=require`). Set it for Production and Preview. Without it, the function falls back to SQLite on Vercel's read-only filesystem and the score endpoints fail. After deploying, post a score and check `/api/leaderboard?seed=N`.

6. In **Settings → Git**, check that the Production Branch is `master`.
7. Custom domain (SPEC D6): `ommsim.psuquants.com`. In **Settings → Domains**, add `ommsim.psuquants.com` and copy the CNAME target Vercel shows (for example `cname.vercel-dns.com` or a project-specific `…vercel-dns-0xx.com`). psuquants.com's DNS is at Namecheap: **Domain List → psuquants.com → Advanced DNS → Add New Record**, Type `CNAME`, Host `ommsim`, Value = the target Vercel showed, TTL Automatic. Wait until Vercel shows "Valid Configuration" (it issues the HTTPS certificate itself).
8. Check `https://ommsim.psuquants.com/healthz` returns `ok`, then play a game and post a score.

The psuquants.com tab page lives in `docs/website/` with instructions for the website repo. `docs/MEETING_NOTES.md` is the script for running a game at a meeting.

## Tuning the scenarios
`tools/simulate.mjs` plays all 100 seeds with three scripted bots (do-nothing, a sensible flow-reading hedger, and a stubborn wrong-vol bot) and checks that the sensible bot clearly wins:
```bash
node tools/simulate.mjs           # report per template, PASS/FAIL checks (exit code 1 on FAIL)
node tools/simulate.mjs --seed 42 # one seed, all three bots
node tools/simulate.mjs --json    # the full report as JSON
```
Any change to `public/scenarios/` changes what seeds produce: rerun the simulator and bump `ENGINE_VERSION` (in `public/js/engine/scenario.js` and `server/settings.py`).

For tuning by hand, `/play?seed=N&debug=1` shows the true vol next to yours every step.
