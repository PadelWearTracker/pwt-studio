type Pair = [number, number];
export type Board = {
  sets: Pair[]; points: Pair | null; tieBreak: boolean; decidingPoint: boolean;
  pointKind?: 'AD1' | 'AD2' | 'SP' | 'GP';
};
export const actors = ['A1', 'A2', 'B1', 'B2'] as const;
export type Actor = typeof actors[number];
type Point = {
  id: string; atMs: number; winner: 'A' | 'B'; scoreAfter: Board;
  actor?: Actor; outcome?: 'WINNER' | 'UNFORCED' | 'FORCED' | 'ERROR';
};
type MatchInfo = {
  provider?: 'PLAYTOMIC' | 'PISTA'; date?: string; time?: string; venue?: string;
  playerLevels?: Partial<Record<Actor, number>>;
};
type RuleChange = { atMs: number; afterPoints: number; pointRule: string };
export type ServiceOrder = { set: number; firstTeam: 'A' | 'B'; firstA?: 1 | 2; firstB?: 1 | 2 };
export type VideoScore = { matchInfo?: MatchInfo; matchFormat?: string; initial: Board; points: Point[]; durationMs: number | null; ruleChanges: RuleChange[]; serviceOrders: ServiceOrder[] };

/** The next rally: each game advances the four-player order. In a tie-break the first turn is one point, then two. */
export function nextServer(board: Board, orders: ServiceOrder[]) {
  const order = orders.find(entry => entry.set === board.sets.length);
  if (!board.points || !order) return;
  const [a, b] = board.sets.at(-1)!;
  const played = board.tieBreak ? board.points[0] + board.points[1] : 0;
  const turn = (a + b + Math.ceil(played / 2)) % 4;
  const first = order.firstTeam === 'A' ? 0 : 1;
  const team = turn % 2 === 0 ? first : 1 - first;
  const opener = team === 0 ? order.firstA : order.firstB;
  return { team, player: opener === undefined ? undefined : turn < 2 ? opener - 1 : 2 - opener };
}

const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const natural = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const pair = (v: unknown): v is Pair => Array.isArray(v) && v.length === 2 && v.every(natural);
const rules = ['ADVANTAGE', 'GOLDEN_POINT', 'STAR_POINT'];
const formats = ['BEST_OF_THREE_TIEBREAK', 'THREE_FULL_SETS_TIEBREAK', 'ONE_SET_NINE_GAMES', 'TIMED_GAMES'];

function board(v: unknown): v is Board {
  return object(v) && Array.isArray(v.sets) && v.sets.length > 0 && v.sets.length <= 3 && v.sets.every(pair) &&
    typeof v.tieBreak === 'boolean' && typeof v.decidingPoint === 'boolean' &&
    (v.points === null || (pair(v.points) && (v.tieBreak || v.points.every(p => p <= 4))));
}

function validDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const fields = /^([0-9]{4}|-[0-9]{4,9}|\+[0-9]{5,9})-(\d{2})-(\d{2})$/.exec(value);
  if (!fields) return false;
  const [, year, month, day] = fields.map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return day > 0 && day <= [0,31,leap ? 29 : 28,31,30,31,30,31,31,30,31,30,31][month];
}

export function parseVideoScore(text: string): VideoScore {
  const v: unknown = JSON.parse(text);
  function invalid(): never { throw new Error('invalid-score'); }
  if (!object(v) || v.format !== 'padelwear-score' || v.version !== 1 || !Array.isArray(v.teams) ||
      v.teams.length !== 2 || v.teams[0] !== 'A' || v.teams[1] !== 'B' ||
      typeof v.matchFormat !== 'string' || !formats.includes(v.matchFormat) ||
      typeof v.pointRule !== 'string' || !rules.includes(v.pointRule) ||
      !(v.matchFormat === 'TIMED_GAMES' ? natural(v.timedMinutes) && v.timedMinutes > 0 : v.timedMinutes === null) ||
      !(v.durationMs === null || natural(v.durationMs)) || !board(v.initial) ||
      !Array.isArray(v.points) || !Array.isArray(v.ruleChanges) || (!v.points.length && v.durationMs === null)) return invalid();
  let matchInfo: MatchInfo | undefined;
  if (v.matchInfo !== undefined) {
    if (!object(v.matchInfo) || Array.isArray(v.matchInfo)) return invalid();
    const { provider, date, time, venue } = v.matchInfo;
    if ((provider !== undefined && provider !== 'PLAYTOMIC' && provider !== 'PISTA') ||
        (date !== undefined && !validDate(date)) ||
        (time !== undefined && (typeof time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?$/.test(time))) ||
        (venue !== undefined && (typeof venue !== 'string' || !venue.trim() || venue.length > 500))) return invalid();
    matchInfo = { provider, date, time, venue };
    const levels = v.matchInfo.playerLevels;
    if (levels !== undefined) {
      if (!provider || !object(levels) || Array.isArray(levels) ||
          Object.keys(levels).some(key => !actors.some(actor => actor === key))) return invalid();
      matchInfo.playerLevels = {};
      for (const actor of actors) {
        const value = levels[actor];
        if (value === undefined) continue;
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return invalid();
        matchInfo.playerLevels[actor] = value;
      }
    }
  }
  const ids = new Set<string>();
  const points: Point[] = [];
  let previous = 0;
  for (const p of v.points) {
    if (!object(p) || typeof p.id !== 'string' || !p.id || ids.has(p.id) || !natural(p.atMs) ||
        p.atMs < previous || (v.durationMs !== null && p.atMs > v.durationMs) ||
        (p.winner !== 'A' && p.winner !== 'B') || !board(p.scoreAfter)) return invalid();
    const { actor, outcome } = p;
    if (actor !== undefined || outcome !== undefined) {
      if ((actor !== 'A1' && actor !== 'A2' && actor !== 'B1' && actor !== 'B2') ||
          (outcome !== 'WINNER' && outcome !== 'ERROR' && outcome !== 'FORCED' && outcome !== 'UNFORCED') ||
          (actor[0] === p.winner) !== (outcome === 'WINNER')) return invalid();
    }
    ids.add(p.id);
    previous = p.atMs;
    points.push({ actor, outcome, id: p.id, atMs: p.atMs, winner: p.winner, scoreAfter: p.scoreAfter });
  }
  const ruleChanges: RuleChange[] = [];
  for (const r of v.ruleChanges) {
    if (!object(r) || !natural(r.atMs) || !natural(r.afterPoints) || r.afterPoints > points.length ||
        typeof r.pointRule !== 'string' || !rules.includes(r.pointRule)) return invalid();
    ruleChanges.push({atMs: r.atMs, afterPoints: r.afterPoints, pointRule: r.pointRule});
  }
  // Count on the complete effective timeline, before a video trim or seek can skip a deuce.
  const changes = new Map(ruleChanges.map(change => [change.afterPoints, change.pointRule]));
  let rule = v.pointRule;
  let advantages: number | undefined;
  function annotate(state: Board, count: number): Board {
    const { sets, points, tieBreak, decidingPoint } = state;
    const result: Board = { sets, points, tieBreak, decidingPoint };
    rule = changes.get(count) ?? rule;
    if (!points || tieBreak) return result;
    if (points[0] === 0 && points[1] === 0) advantages = 0;
    if (decidingPoint) {
      if (rule === 'STAR_POINT') result.pointKind = 'SP';
      if (rule === 'GOLDEN_POINT') result.pointKind = 'GP';
    } else if (rule === 'STAR_POINT' && points.includes(4) && advantages !== undefined) {
      advantages++;
      if (advantages <= 2) result.pointKind = advantages === 1 ? 'AD1' : 'AD2';
    }
    return result;
  }
  const initial = annotate(v.initial, 0);
  points.forEach((point, index) => { point.scoreAfter = annotate(point.scoreAfter, index + 1); });
  const serviceOrders: ServiceOrder[] = [];
  if (v.serviceOrders !== undefined) {
    if (!Array.isArray(v.serviceOrders) || v.serviceOrders.length > 3) return invalid();
    for (const order of v.serviceOrders) {
      if (!object(order) || !natural(order.set) || order.set < 1 || order.set > 3 ||
          serviceOrders.some(entry => entry.set === order.set) || (order.firstTeam !== 'A' && order.firstTeam !== 'B') ||
          (order.firstA !== undefined && order.firstA !== 1 && order.firstA !== 2) ||
          (order.firstB !== undefined && order.firstB !== 1 && order.firstB !== 2)) return invalid();
      serviceOrders.push({ set: order.set, firstTeam: order.firstTeam, firstA: order.firstA, firstB: order.firstB });
    }
  }
  return { matchInfo, matchFormat: v.matchFormat, initial, points, durationMs: v.durationMs, ruleChanges, serviceOrders };
}

// Seconds of extra display are a rendering choice, never reported as recorded match duration.
export function clipEndMs(match: VideoScore) {
  const last = match.points.at(-1)?.atMs ?? 0;
  return match.durationMs !== null && match.durationMs > last ? match.durationMs : last + 2000;
}

export function pointLabel(board: Board, row: number): string {
  const value = board.points?.[row];
  if (value === undefined) return '–';
  if (!board.tieBreak && (board.pointKind === 'SP' || board.pointKind === 'GP')) return board.pointKind;
  if (value === 4 && !board.tieBreak && (board.pointKind === 'AD1' || board.pointKind === 'AD2')) return board.pointKind;
  return board.tieBreak ? String(value) : ['0', '15', '30', '40', 'AD'][value];
}

export function gamePointFor(board: Board, team: number) {
  if (!board.points || board.tieBreak) return false;
  const own = board.points[team], other = board.points[1 - team];
  return board.decidingPoint || (own === 4 && other === 3) || (own === 3 && other < 3);
}

export function wonSet(high: number, low: number, nineGames: boolean) {
  return nineGames ? high === 9 && low <= 8 :
    (high === 6 && low <= 4) || (high === 7 && (low === 5 || low === 6));
}

/** What can the next rally decide? Never use the eventual winner or a later score. */
export function scoreMoment(board: Board, format: VideoScore['matchFormat'], serving?: number) {
  const { points, sets, tieBreak, pointKind } = board;
  if (!points) return;
  const games = sets.at(-1)!;
  const nine = format === 'ONE_SET_NINE_GAMES';
  if (nine || format === 'BEST_OF_THREE_TIEBREAK' || format === 'THREE_FULL_SETS_TIEBREAK') {
    const at = nine ? 8 : 6;
    for (const team of [0, 1]) {
      const opp = 1 - team;
      const closesSet = tieBreak
        ? games[0] === at && games[1] === at && points[team] >= 6 &&
          points[team] > points[opp] && (points[team] === 6 || points[team] === points[opp] + 1)
        : gamePointFor(board, team) && games[team] > games[opp] &&
          wonSet(games[team] + 1, games[opp], nine);
      if (!closesSet) continue;
      // Three full sets can continue even after a team has already won the match.
      if (nine) return sets.length === 1 ? 'matchPoint' : undefined;
      const previous = sets.slice(0, -1);
      if (previous.every(([a, b]) => wonSet(Math.max(a, b), Math.min(a, b), false)) &&
          previous.filter(set => set[team] > set[opp]).length === 1) return 'matchPoint';
      return 'setPoint';
    }
  }
  if (pointKind === 'SP') return 'star';
  if (pointKind === 'GP') return 'golden';
  if (serving !== undefined && gamePointFor(board, 1 - serving)) return 'breakPoint';
}

/** Elapsed match time as m:ss or h:mm:ss, the precision a video editor timeline shows. */
export function elapsed(ms: number) {
  const seconds = Math.floor(ms / 1000);
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** A length people read, not a timecode: "45 s", "12 min", "1 h 20 min". */
export function durationText(ms: number) {
  if (ms < 60000) return `${Math.round(ms / 1000)} s`;
  const minutes = Math.round(ms / 60000);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

/** Score shown after `index` points (0 = match start) and when it appeared. */
export function scoreAt(match: VideoScore, index: number) {
  const point = match.points[index - 1];
  return { atMs: point?.atMs ?? 0, state: point?.scoreAfter ?? match.initial, point };
}

export function scoreIndexAtTime(match: VideoScore, atMs: number) {
  let low = 0, high = match.points.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (match.points[middle].atMs <= atMs) low = middle + 1;
    else high = middle;
  }
  return low;
}

export type ClipRange = { startMs: number; endMs: number };

/** Jump between distinct score changes on a time-based playhead. */
export function adjacentPointTime(match: VideoScore, atMs: number, direction: -1 | 1) {
  if (direction === 1) return match.points[scoreIndexAtTime(match, atMs)]?.atMs;
  if (atMs <= 0) return undefined;
  return scoreAt(match, scoreIndexAtTime(match, atMs - 1)).atMs;
}

/** Games per set in recorded order, recorder's team first, e.g. "6-3 6-2". */
export function setsText(board: Board) {
  return board.sets.map(([a, b]) => `${a}-${b}`).join(' ');
}

/** Recorded length; null when the export carries no end and no point. */
export function recordedMs(match: VideoScore) {
  return match.durationMs ?? match.points.at(-1)?.atMs ?? null;
}
