import { nextServer, type Actor, type ServiceOrder, type VideoScore } from './videoScore.ts';

const actors: Actor[] = ['A1', 'A2', 'B1', 'B2'];
type Pair = [number, number];
type SetRecap = {
  set: number; games: Pair; duration: number; points: Pair;
  breaks?: { won: Pair; chances: Pair }; winners?: Pair; errors?: Pair;
};
type MatchRecap = { duration: number; games: Pair[]; balances: number[][] };
export type Recap = SetRecap | MatchRecap;

// The point closing a set already shows the next set on its board. Attribute it
// (and the break opportunity) using the state immediately before the rally.
export function recaps(match: VideoScore, orders: ServiceOrder[] = match.serviceOrders): Recap[] {
  let before = match.initial;
  if (match.matchFormat === 'TIMED_GAMES' || before.sets.length !== 1 || before.tieBreak ||
      !before.points || [...before.sets[0], ...before.points].some(n => n !== 0)) return [];
  const nineGames = match.matchFormat === 'ONE_SET_NINE_GAMES';
  const sets: SetRecap[] = [];
  const balances = [[0, 0, 0, 0]];
  const totals = [0, 0, 0, 0];
  let start = 0;
  let current: SetRecap | undefined;
  for (const point of match.points) {
    const { actor, outcome, scoreAfter: after } = point;
    const set = before.sets.length;
    if (!before.points || set !== sets.length + 1 || after.sets.length < set || after.sets.length > set + 1) return [];
    const server = nextServer(before, orders);
    current ??= {
      set, games: [0, 0], duration: 0, points: [0, 0], winners: [0, 0], errors: [0, 0],
      breaks: server ? { won: [0, 0], chances: [0, 0] } : undefined,
    };
    const winner = point.winner === 'A' ? 0 : 1;
    current.points[winner]++;
    if (server && current.breaks && !before.tieBreak) {
      const receiver = 1 - server.team;
      const score = before.points[receiver];
      if (before.decidingPoint || score === 4 || (score === 3 && before.points[server.team] < 3)) {
        current.breaks.chances[receiver]++;
        if (winner === receiver) current.breaks.won[receiver]++;
      }
    }
    if (!actor || !outcome) current.winners = current.errors = undefined;
    else if (outcome === 'ERROR') current.errors = undefined;
    else if (outcome === 'WINNER' && current.winners) current.winners[winner]++;
    else if (outcome === 'UNFORCED' && current.errors) current.errors[1 - winner]++;

    if (actor) totals[actors.indexOf(actor)] += outcome === 'WINNER' ? 1 : outcome === 'UNFORCED' ? -1 : 0;
    if (after.sets.length > set || after.points === null) {
      const games = after.sets[set - 1];
      const high = games[winner], low = games[1 - winner];
      const closed = nineGames ? high === 9 && low <= 8 :
        (high === 6 && low <= 4) || (high === 7 && (low === 5 || low === 6));
      if (!closed || (after.points === null && after.sets.length !== set)) return sets;
      current.games = games;
      current.duration = point.atMs - start;
      sets.push(current);
      // One sample per completed set. No interpolation of unrecorded rallies.
      balances.push(totals.slice());
      start = point.atMs;
      current = undefined;
    }
    before = after;
  }
  if (before.points !== null || !sets.length || sets.some(s => !s.winners || !s.errors)) return sets;
  const won = sets.filter(s => s.games[0] > s.games[1]).length;
  const complete = nineGames ? sets.length === 1 :
    match.matchFormat === 'THREE_FULL_SETS_TIEBREAK' ? sets.length === 3 : Math.max(won, sets.length - won) === 2;
  if (!complete) return sets;
  return [...sets, { duration: match.durationMs ?? start, games: before.sets, balances }];
}
