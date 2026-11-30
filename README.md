# PSU Quants Options MM

A browser game for PSU Quants members: market-make options on one fictional futures contract, take fills from scripted seeded order flow, hedge, and get scored at Game Over. The full design is in [docs/SPEC.md](docs/SPEC.md).

All game logic runs in the browser (`web/js/engine/`). The Python server in `server/` serves the static site, the `scenarios/` folder, `/healthz`, and (from M7) the leaderboard API.

## Requirements
- Python 3.14 (Render runs 3.14.4)
- Node 20 or newer, for engine tests only. There are no npm dependencies and no build step.

## Run locally
bash:
```bash
cd server
python -m venv .venv
source .venv/bin/activate        # Windows Git Bash: source .venv/Scripts/activate
pip install -r requirements.txt
uvicorn app:app --reload --port 8000
```

PowerShell:
```powershell
cd server
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app:app --reload --port 8000
```

Open http://localhost:8000. The routes are:

| Path | Serves |
|------|--------|
| `/` | `web/index.html` |
| `/play` | `web/play.html` |
| `/leaderboard` | `web/leaderboard.html` |
| `/manual` | `web/manual.html` |
| `/css/...`, `/js/...` | files under `web/` |
| `/scenarios/...` | files under `scenarios/` (read-only) |
| `/healthz` | `ok` |

### Settings (environment variables)
| Variable | Default | Used for |
|----------|---------|----------|
| `DATABASE_URL` | `sqlite:///./options-mm.sqlite` | leaderboard storage (M7) |
| `ALLOWED_ORIGINS` | empty | comma-separated CORS origins; leave empty when the site and API share one service |

## Tests
From the repo root:
```bash
node --test "tests/js/**/*.test.js"
```

From `server/` with the venv active:
```bash
pytest -q
```

## Deploy (Render)
`render.yaml` defines one free Python web service. Its root directory is `server/`, and it serves both the static site and the API.

1. Push this repo to GitHub.
2. In Render: **New → Blueprint**, pick the repo. Render reads `render.yaml` and creates the `psuquants-options-mm` service.
3. Wait for the first deploy. Then check `https://psuquants-options-mm.onrender.com/healthz` returns `ok`.
4. Push a change that touches only `web/` and confirm Render auto-deploys it. The `buildFilter` in `render.yaml` is meant to make that happen, despite `rootDir: server`.

The free plan sleeps after 15 minutes without traffic. The first request after that takes about a minute.

Later:
- **M7:** create a Postgres database and set `DATABASE_URL` on the service.
- **M8:** add the custom domain (SPEC D6) under the service's **Settings → Custom Domains**, and add the DNS record Render shows.
