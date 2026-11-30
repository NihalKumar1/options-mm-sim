# M3: Seeds, scenarios, tape & clock

> Paste the prompt below into Claude Code from the repo root.

---

Read `CLAUDE.md` and `docs/SPEC.md` §3.2, §3.3 (including §3.3.1), §3.7, §3.8, §4 (all of it), §6 (pages), §9. We're doing **Milestone M3 only**.

**Goal:** a seed number 1–100 produces a concrete scenario and a deterministic tape, and the game clock plays it: the future moves, time decays, the hidden true vol drifts, and the board reprices every step. No fills yet.

**Build:**
1. `prng.js`: a string hash (e.g. cyrb128) → sfc32 generator. Export `createRng(seedString)` returning `{ uniform(), normal(), int(lo, hi), poisson(lambda), weightedChoice(items, weights), fork(label) }`. `fork(label)` derives an *independent* sub-stream so that tuning one part of the tape doesn't reshuffle the others.
2. `seed.js`: `parseSeed(input)` → integer 1–100, or a clear error for anything else ("0", "101", "abc", "4.5"). `randomSeed()` lives in the **UI** (it may use `Math.random`), not in the engine.
3. Scenario templates: `public/scenarios/index.json` (an ordered list of template ids) and two starter templates in `public/scenarios/templates/`: `CALM` and `VOLSPIKE`, following the template shape in SPEC §9.1. (The full library comes in M8.)
4. `scenario.js`: `generateScenario(seed, templates)` → a concrete scenario (SPEC §4.2, §9.2). It uses `createRng("scenario:" + seed)`, picks a template by weight, resolves every `{min, max}` range, resolves `"waypoint0"`-style step references, builds the strike list centered on F0, and stamps `seed`, `templateId` and `engineVersion`. Validate the output, and throw a clear error if a template is malformed.
5. `tape.js`: `buildTape(scenario, seed)` → `{ F[], trueVol[], orders: Map<step, Order[]>, competitorQuotes: Map<step, Quote[]>, restingCombos: Map<step, Combo[]> }`, using `createRng("tape:" + seed)` with forks for `futures`, `trueVol`, `flow`, `competitor` and `combos`. Implement SPEC §3.3 (GBM with regime vol, drift, jumps), §3.3.1 (true vol path: open + start offset → waypoints → **end = open + clipped normal endNoise**, linear between points plus step noise), §3.7, §3.8 and §3.10. The order and quote shapes must match SPEC exactly. Keep raw floats internally and round only for display.
6. `engine.js`: `initState(scenario, tape)` and `step(state, actions)` → `{ state, events }`. In M3, `step` advances the clock, updates F and T, applies queued **player-control actions** (vol ticks, edge/size, pull/requote), and emits "new orders arrived" events (display only, no matching yet). Write `step` so matching can be added in M4 without restructuring.
7. Action queue: convert M2's `dispatch` so actions are queued and applied at the next step boundary (CLAUDE.md rule 3).
8. `stateHash(state)`: a stable hash of the important state, for determinism tests.
9. **UI:**
   - HUD: **Seed N**, step/numSteps, clock, F (green/red tick), DTE, r, and Start/Pause/Reset. Pause is always allowed; there's no speed control (SPEC §3.2). Don't show the scenario type during play (SPEC §4.2).
   - Charts: the futures price and the player's ATM vol over time on twin axes (as in the Akuna sim).
   - A temporary "incoming orders" list showing the flow.
   - **Landing page:** a big **[Start game]** button → a random seed 1–100 → `/play?seed=N`, plus "or enter seed: [ ] [Go]" with validation. `/play` with no seed picks a random one and rewrites the URL (`history.replaceState`) so the seed is visible and shareable.

**Tests:**
- `parseSeed` accepts 1 to 100 and rejects everything else.
- `generateScenario`: same seed → deep-equal scenario; **all 100 seeds** produce valid scenarios; both templates get picked at least once across the 100 seeds.
- Tape: same seed → identical hash; different seeds → different hashes; forked streams are independent (changing flow parameters doesn't change `F[]`).
- **True vol end state:** for all 100 seeds, `trueVol[numSteps]` is within the template's `trueVolEndNoise` range of the opening surface, for each parameter.
- Replay: `initState` + `step` with a fixed action list, run twice, gives identical `stateHash` at every step.
- Statistical sanity (loose bounds): the realized vol of `F[]` over a long run is near the scenario vol; the Poisson mean is about `ordersPerStep`.
- Grep-style test: the string `Math.random` doesn't appear anywhere in `public/js/engine/`.

**Acceptance criteria:** two browser tabs on `/play?seed=42` show the same futures path and the same incoming orders, step for step; Reset restarts the identical game; [Start game] gives a random seed whose number shows in the URL and HUD; all tests green.

**Don't:** fill orders, track positions, score, or build the leaderboard.
