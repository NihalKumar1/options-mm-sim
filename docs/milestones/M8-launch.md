# M8: Scenario library, polish & launch

> Paste the prompt below into Claude Code from the repo root.

---

Read `CLAUDE.md` and all of `docs/SPEC.md`. We're doing **Milestone M8 only**. Confirm D6 (subdomain) with me first.

**Goal:** all 100 seeds give good, varied games. The game has a manual, a polished UI, a link from psuquants.com, and a deployed production instance.

**Build:**
1. **Template library** in `public/scenarios/templates/`, added to `public/scenarios/index.json` in a fixed order (at least 6 types), each with a one-line description shown at Game Over:
   - `CALM`: low realized vol, gentle true-vol drift, mostly noise flow; learn to quote and hedge.
   - `VOLSPIKE`: a jump mid-game, true ATM vol spikes and then fades back toward the open; learn to move ATM vol fast.
   - `SKEWSHIFT`: ATM stays put but skew steepens, then partly recovers; learn the skew control and Slope.
   - `TREND`: steady drift in the future; learn delta management.
   - `PICKOFF`: high informed share; learn to read one-sided flow.
   - `COMPETE`: an aggressive competitor; learn when to tighten and when to step back.
   Set the template weights so the 100 seeds give a sensible mix (report the count of each type across seeds 1–100).
2. A dev-only `/play?seed=N&debug=1` overlay that shows the true vol vs yours each step, for tuning. It's fine for this to be reachable by anyone (no anti-cheat), but keep it off by default and don't link to it.
3. **Tuning pass across all 100 seeds:** write `tools/simulate.mjs` (Node, no dependencies), which plays every seed with three scripted bots: (a) do-nothing, (b) a sensible bot that adjusts vol toward one-sided flow and keeps delta hedged, and (c) a stubborn wrong-vol bot. Report score distributions per template. Tune parameters until (b) clearly beats (a) and (c) on almost every seed, no seed is degenerate (no fills at all, or ridiculous P&L), and breach penalties matter but don't dominate. Bump `engineVersion` when done.
4. **Manual (`manual.html`):** what every column and Greek means, how vol/skew/curv work (with the formula), matching rules, how Game Over scoring works (true-surface mark + time-in-breach penalties), keyboard shortcuts, and a five-bullet quick start.
5. **Polish:** consistent theme with psuquants.com, number formatting, hover tooltips on every Greek, a responsive minimum (laptop 1280px and up; show a "use a laptop" notice on small screens), basic accessibility (focus states, aria-labels on buttons), and no console errors.
6. **psuquants.com tab:** write `options.html` for the main site in the same style as `exchange.html` (description and an "Open the simulator" button). Hand it to me as a file to add to the main site repo; don't edit that repo.
7. **Deploy (Vercel):** confirm the production deployment from `master`, `DATABASE_URL` (Neon pooled string) in the Vercel project settings, the custom domain (D6) added under the project's Domains with instructions for the Cloudflare DNS record Vercel shows, and a `/healthz` check on the custom domain. Write a short `docs/MEETING_NOTES.md`: announce a seed number, and players hit [Post score] at Game Over.

**Acceptance criteria:** the simulation report shows the sensible bot beating the others across templates; a full game on at least one seed of every template works on the production URL, including posting a score; the leaderboard shows it.
