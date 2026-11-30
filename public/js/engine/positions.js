export function emptyPositions() {
  return { calls: {}, puts: {}, futures: 0, cash: 0 };
}

export function netByStrike(positions, K) {
  const calls = positions.calls[K] ?? 0;
  const puts = positions.puts[K] ?? 0;
  return { net: calls + puts, calls, puts };
}
