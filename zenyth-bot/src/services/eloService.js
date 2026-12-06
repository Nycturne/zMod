/**
 * Pure 1v1 ELO rating calculation supporting decisive wins and draws.
 */
export function calculate1v1Elo({
  player1Elo = 1000,
  player2Elo = 1000,
  outcome = 'win',
  kFactor = 32,
  minElo = 100
}) {
  if (outcome !== 'win' && outcome !== 'draw') {
    throw new Error(`Unsupported match outcome: ${String(outcome)}`);
  }

  const r1 = Number(player1Elo) || 1000;
  const r2 = Number(player2Elo) || 1000;
  const expected1 = 1 / (1 + 10 ** ((r2 - r1) / 400));
  const actual1 = outcome === 'win' ? 1 : 0.5;

  let delta1 = Math.round(kFactor * (actual1 - expected1));
  if (outcome === 'win') {
    delta1 = Math.max(1, delta1);
  }
  const delta2 = -delta1;

  const newPlayer1Elo = Math.max(minElo, r1 + delta1);
  const newPlayer2Elo = Math.max(minElo, r2 + delta2);

  return {
    player1Before: r1,
    player2Before: r2,
    player1After: newPlayer1Elo,
    player2After: newPlayer2Elo,
    player1Delta: newPlayer1Elo - r1,
    player2Delta: newPlayer2Elo - r2
  };
}

/**
 * Compute win rate percentage rounded to one decimal place.
 */
export function computeWinRate(wins = 0, losses = 0, draws = 0) {
  const total = (Number(wins) || 0) + (Number(losses) || 0) + (Number(draws) || 0);
  if (total === 0) return 0;
  return Math.round(((Number(wins) || 0) / total) * 1000) / 10;
}
