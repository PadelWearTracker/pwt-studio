import type { Board, VideoScore } from './videoScore';

// A fictional passage of play, independent of the downloadable phone-format fixture.
export function exampleMatch(): VideoScore {
  const board = (a: number, b: number, games = 3): Board => ({
    sets: [[6, 4], [games, 2]], points: [a, b], tieBreak: false, decidingPoint: false,
  });
  const rallies = [
    ['A', board(3, 3)], ['B', board(3, 4)], ['A', board(3, 3)],
    ['A', board(4, 3)], ['A', board(0, 0, 4)], ['B', board(0, 1, 4)],
    ['A', board(1, 1, 4)], ['B', board(1, 2, 4)], ['B', board(1, 3, 4)],
  ] as const;
  return {
    matchFormat: 'BEST_OF_THREE_TIEBREAK',
    initial: board(2, 3), durationMs: 180_000, ruleChanges: [],
    serviceOrders: [{ set: 2, firstTeam: 'B', firstA: 2, firstB: 1 }],
    points: rallies.map(([winner, scoreAfter], i) => ({
      id: String(i), atMs: [8000, 25000, 37000, 62000, 85000, 107000, 125000, 146000, 172000][i],
      winner, scoreAfter,
    })),
  };
}
