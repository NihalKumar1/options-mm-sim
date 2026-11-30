# M7: Leaderboard (super light)

> Paste the prompt below into Claude Code from the repo root.

---

Read `CLAUDE.md` and `docs/SPEC.md` §5.2 and §12. We're doing **Milestone M7 only**. **First confirm decision D5 (storage) with me.** Show me the proposed default and wait.

**Goal:** after Game Over, a player types a name and posts their score. Each seed (1–100) has a leaderboard showing each name's best score. That's it: **no live updates, no rooms, no anti-cheat** (CLAUDE.md rule 7).

**Build (server):**
1. `server/models.py` / `db.py` (SQLAlchemy): a single table `scores(id, seed, name, score, pnl_true, penalty, engine_version, created_at)` with an index on `(seed, engine_version)`. SQLite when `DATABASE_URL` isn't set, Postgres otherwise. Create tables on startup (`create_all`); no migration tool needed yet.
2. `POST /api/scores` with body `{ seed, name, score, pnlTrue, penalty, engineVersion }`:
   - basic input sanity only: seed is an integer 1–100; name is trimmed, HTML/control chars stripped, 1–24 characters; numbers are finite. Otherwise return 400 with a short message;
   - stores the row and returns `{ ok: true, rank }`, where rank is the name's position on that seed's best-per-name board after this post.
3. `GET /api/leaderboard?seed=N&limit=50` → `[{ rank, name, score, pnlTrue, penalty, createdAt }]`:
   - only rows where `engine_version` = the current version (read from one shared constant or settings value);
   - **best run per name**: group by `lower(trim(name))`, take each name's max score, and display the name as written in that best run;
   - order by score desc; ties go to the earlier post.
4. pytest: validation (seed 0/101/"x", empty or 25-char name, NaN/Infinity), best-per-name with mixed-case duplicates, tie ordering, engine-version filtering, and rank returned from POST.

**Build (client):**
5. `web/js/api.js`: `postScore(payload)` and `getLeaderboard(seed)`. If the server is waking up (network error or 502/503), show "Server waking up… retrying" and retry with backoff for up to ~60 s.
6. On the Game Over screen, add a name box (pre-filled from the last name used, via `localStorage` in try/catch) and **[Post score]**. After posting, show "Posted! You're #R on seed N" and a [View leaderboard] link. Players can play again and post again as often as they like.
7. `leaderboard.html`: a seed picker (1–100, defaulting to `?seed=` or the last seed played), a plain table (rank, name, score, P&L @ true, penalty, date), and a manual [Refresh] button. No polling or auto-refresh. Highlight rows matching the remembered name.

**Acceptance criteria:** two browsers can play seed 42, post under different names, and both appear in the right order; posting again with a better score under the same name (different capitalization) replaces that name's displayed score, and a worse score doesn't; the leaderboard page makes exactly one request per load or refresh; all tests green.

**Don't:** add rate limits, score verification, action-log uploads, meeting codes, admin tools, or WebSockets.
