import { SEED_MIN, SEED_MAX } from "../engine/seed.js";

export function randomSeed() {
  return SEED_MIN + Math.floor(Math.random() * (SEED_MAX - SEED_MIN + 1));
}

export function playUrl(seed) {
  return `/play?seed=${seed}`;
}

export function leaderboardUrl(seed) {
  return `/leaderboard?seed=${seed}`;
}
