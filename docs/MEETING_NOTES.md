# Running the simulator at a meeting

About 10 minutes: 2 to explain, 5 to play, 3 for results.

## Before the meeting
- Check https://ommsim.psuquants.com/healthz shows `ok`.
- Pick a seed (any number 1–100). The scenario type stays hidden until Game Over, so don't say which kind of market it is.
- Have https://ommsim.psuquants.com/manual open in case questions come up.

## At the meeting
1. **Announce the seed:** "Everyone go to **ommsim.psuquants.com/play?seed=42**" (or open the site, type 42 in the seed box and press Go). Laptops only; the board needs a window at least 1280 px wide.
2. **Quick rules (one minute):**
   - Your quotes are live on every strike. Lifted on offers = vol too low (Q raises ATM); hit on bids = vol too high (A lowers it).
   - Keep |Δ| under 25 and |Vega| under $7,000. Hedge delta with the **Buy 10 / Sell 10** futures buttons (no auto-flatten). Every second over a limit costs $100.
   - At the end your book is marked at the hidden true vol.
3. **Start together:** everyone presses **Start** (or Space) on "go". A game is 5 minutes. Pausing is allowed, but it puts you behind the room.
4. **At Game Over:** type your name and hit **[Post score]**. Each run can be posted once, and the board keeps each name's best score, so retries are fine.
5. **Results:** open https://ommsim.psuquants.com/leaderboard?seed=42 on the projector and press Refresh once everyone has posted. Nothing updates live.

## Talking points afterwards
- The Game Over screen reveals the scenario type and shows your final vol against the true one. Ask the top scores what they saw in the flow and when they moved their vol.
- Compare P&L at your own theo with P&L at the true surface. The gap is what a wrong vol cost.
- Look at the breach penalties: how many seconds over the limit, and what it cost.

## If something goes wrong
- "This game is out of date" when posting: the game was updated mid-session. Reload the page and replay. Scores from older versions don't show on the board.
- "Couldn't reach the server": the client retries for about a minute. If it gives up, post again from the same Game Over screen.
