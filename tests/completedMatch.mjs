/** Two synthetic 6–0 sets. Each game is won in four rallies, with all four actors. */
export function completedMatch() {
  const games = [[0, 0]];
  const board = points => ({ sets: structuredClone(games), points, tieBreak: false, decidingPoint: false });
  const initial = board([0, 0]);
  const points = [];
  for (let i = 1; i <= 48; i++) {
    if (i % 4 === 0) games.at(-1)[0]++;
    if (i === 24) games.push([0, 0]);
    const [actor, outcome] = [['A1','WINNER'], ['A2','WINNER'], ['B1','UNFORCED'], ['B2','FORCED']][(i - 1) % 4];
    points.push({ id: String(i), atMs: i * 10000, winner: 'A', actor, outcome,
      scoreAfter: board(i === 48 ? null : [i % 4, 0]) });
  }
  return {
    format: 'padelwear-score', version: 1, teams: ['A', 'B'], matchFormat: 'BEST_OF_THREE_TIEBREAK',
    pointRule: 'ADVANTAGE', timedMinutes: null, durationMs: 485000, initial, ruleChanges: [], points,
    serviceOrders: [{ set: 1, firstTeam: 'A' }],
    matchInfo: { provider: 'PISTA', date: '2026-03-04', time: '18:30', venue: 'Club <local>', playerLevels: { A1: 0, A2: 3.25, B2: 5.1 } },
  };
}
