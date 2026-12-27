import assert from 'node:assert/strict';
import { recaps } from '../src/lib/recaps.ts';
import { completedMatch } from './completedMatch.mjs';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { nextServer, scoreMoment, pointLabel, parseVideoScore, clipEndMs, durationText, elapsed, adjacentPointTime, recordedMs, scoreAt, scoreIndexAtTime, setsText } from '../src/lib/videoScore.ts';
import { readScoreLink } from '../src/lib/videoScoreLink.ts';
import { boardPalette, boardPresets, contrast, defaultBoardStyle, inkOn } from '../src/lib/boardColors.ts';
import { boardPlace, edgeMargins, encodingFor, exportMode, formatFor, needsFraming, outputFrame, videoFormats } from '../src/lib/videoFormats.ts';

const fixture = readFileSync(new URL('../examples/video_score_v1.json', import.meta.url), 'utf8');
test('render the shared Android export using its recorded duration and score order', () => {
  const match = parseVideoScore(fixture);
  assert.equal(clipEndMs(match), 30000);
  assert.deepEqual(match.points.map(p => p.winner), ['A', 'B', 'B']);
  assert.deepEqual(match.points.at(-1).scoreAfter.points, [1, 2]);
  assert.equal(elapsed(5400015), '1:30:00');
  assert.equal(elapsed(65999), '1:05');
  assert.deepEqual([44600, 754000, 4817000].map(durationText), ['45 s', '13 min', '1 h 20 min']);
  assert.equal(clipEndMs({...match, durationMs: null}), 27000);
  assert.equal(clipEndMs({...match, durationMs: 25000}), 27000);
  assert.equal(clipEndMs(parseVideoScore(JSON.stringify({...JSON.parse(fixture), points: []}))), 30000);
});
test('start the scoreboard at a chosen point and summarise the recorded match', () => {
  const match = parseVideoScore(fixture);
  assert.deepEqual(scoreAt(match, 0), { atMs: 0, state: match.initial, point: undefined });
  assert.equal(scoreAt(match, 2).atMs, match.points[1].atMs);
  assert.equal(scoreAt(match, 2).state, match.points[1].scoreAfter);
  assert.equal(setsText({ sets: [[6, 3], [2, 6], [7, 6]] }), '6-3 2-6 7-6');
  assert.equal(recordedMs(match), 30000);
  assert.equal(recordedMs({...match, durationMs: null}), match.points.at(-1).atMs);
  assert.equal(recordedMs({...match, durationMs: null, points: []}), null);
});
test('reject unknown versions, reordered/duplicate points, partial files and invalid score states', () => {
  for (const change of [
    m => m.version++, m => m.points.reverse(), m => m.points[1].id = m.points[0].id,
    m => m.points[0].winner = 'unknown', m => m.points[0].atMs = -1,
    m => m.durationMs = 1000, m => m.initial.points[0] = 15, m => delete m.points,
    m => m.ruleChanges.push({atMs: 2, afterPoints: 99, pointRule: 'GOLDEN_POINT'}),
  ]) {
    const m = JSON.parse(fixture);
    change(m);
    assert.throws(() => parseVideoScore(JSON.stringify(m)));
  }
});

test('scrub between points and step to distinct changes, including from the final hold', () => {
  const match = parseVideoScore(fixture);
  assert.equal(scoreIndexAtTime(match, -1000), 0);
  assert.equal(scoreIndexAtTime(match, 14999), 1);
  assert.equal(scoreIndexAtTime(match, 15000), 2);
  assert.equal(adjacentPointTime(match, 0, -1), undefined);
  assert.equal(adjacentPointTime(match, 4000, -1), 0);
  assert.equal(adjacentPointTime(match, 4000, 1), 5000);
  assert.equal(adjacentPointTime(match, 5000, 1), 15000);
  assert.equal(adjacentPointTime(match, 15000, -1), 5000);
  assert.equal(adjacentPointTime(match, 30000, -1), 25000);
  assert.equal(adjacentPointTime(match, 30000, 1), undefined);
  match.points[2].atMs = 15000;
  assert.equal(scoreIndexAtTime(match, 15000), 3);
  assert.equal(adjacentPointTime(match, 15000, 1), undefined);
  assert.equal(adjacentPointTime(match, 15000, -1), 5000);
});

test('direct score links read the same JSON and reject malformed or oversized payloads', async () => {
  const link = data => '#score-v1=' + gzipSync(data).toString('base64url');
  assert.equal(await readScoreLink(link(fixture)), fixture);
  await assert.rejects(readScoreLink('#score-v2=' + gzipSync(fixture).toString('base64url')));
  await assert.rejects(readScoreLink('#score-v1=hello'), /./);
  await assert.rejects(readScoreLink('#score-v1=' + 'A'.repeat(12001)), /invalid-score-link/);
  await assert.rejects(readScoreLink(link(Buffer.alloc(8 * 1024 * 1024 + 1))), /invalid-score-link/);
});

test('finished videos follow the clip orientation, offer cropping only when it matters and cap slow motion', () => {
  assert.deepEqual([[1080, 1920], [1920, 1080], [1000, 1000]].map(size => formatFor(...size)), ['vertical', 'landscape', 'landscape']);
  assert.equal(needsFraming(3840, 2160, 'landscape'), false);
  assert.equal(needsFraming(1920, 1080, 'vertical'), true);
  assert.equal(needsFraming(1440, 1080, 'landscape'), true);
  assert.deepEqual([29.97, 59.94, 240].map(encodingFor), [
    { frameRate: undefined, bitrate: 8_000_000 }, { frameRate: undefined, bitrate: 12_000_000 }, { frameRate: 60, bitrate: 12_000_000 },
  ]);
});

test('the scoreboard stays top left in the visible area, at the chosen distance from the edge in landscape', () => {
  for (const [format, { width, height, covered }] of Object.entries(videoFormats)) {
    for (const margin of Object.keys(edgeMargins)) {
      const board = boardPlace(format, margin);
      assert.ok(board.x >= width * covered.side / 100 && board.y >= height * covered.top / 100, 'the scoreboard starts in the visible area');
      assert.ok(board.x + board.width <= width * (1 - covered.side / 100), 'the scoreboard ends in the visible area');
    }
  }
  assert.deepEqual(['small', 'medium', 'large'].map(margin => boardPlace('landscape', margin).x), [12, 24, 48]);
  assert.deepEqual(boardPlace('landscape'), { x: 24, y: 24, width: 413 });
  assert.deepEqual(boardPlace('vertical', 'small'), boardPlace('vertical', 'large'));
});

test('finished videos require a stream above ten minutes and a trim above two hours', () => {
  for (const disk of [true, false]) {
    assert.equal(exportMode(600_000, disk), 'download');
    assert.equal(exportMode(600_001, disk), disk ? 'disk' : 'trim');
    assert.equal(exportMode(7_200_000, disk), disk ? 'disk' : 'trim');
    assert.equal(exportMode(7_200_001, disk), 'trim');
  }
});

test('HD output scales the margins and scoreboard without changing the relative framing', () => {
  for (const format of Object.keys(videoFormats)) {
    for (const margin of Object.keys(edgeMargins)) {
      const full = outputFrame(format, margin, 1080);
      const hd = outputFrame(format, margin, 720);
      assert.equal(hd.width * 3, full.width * 2);
      assert.equal(hd.height * 3, full.height * 2);
      assert.deepEqual(full.board, boardPlace(format, margin));
      for (const key of ['x', 'y', 'width']) assert.ok(Math.abs(hd.board[key] - full.board[key] * 2 / 3) <= 0.5);
    }
  }
  assert.deepEqual(encodingFor(30, 720), { frameRate: undefined, bitrate: 4_000_000 });
  assert.deepEqual(encodingFor(60, 720), { frameRate: undefined, bitrate: 6_000_000 });
  assert.deepEqual(encodingFor(120, 720), { frameRate: 60, bitrate: 6_000_000 });
});

test('all three styles can be restored by color, with distinct and legible server text', () => {
  assert.equal(defaultBoardStyle.id, 'ivory');
  assert.deepEqual(boardPresets.map(style => style.id), ['ivory', 'carbon', 'pwt']);
  for (const preset of boardPresets) {
    const { id, panel, ink, serverInk, sets, muted, active, activeInk, points, pointsInk, tab, tabInk, logoInk } = boardPalette(preset);
    assert.equal(id, preset.id);
    assert.notEqual(serverInk, ink);
    assert.ok(contrast(logoInk, panel) >= 3);
    for (const [fg, bg] of [[ink, panel], [serverInk, panel], [muted, sets], [activeInk, active], [pointsInk, points], [tabInk, tab]]) {
      assert.ok(contrast(fg, bg) >= 4.5, `${id}: ${fg} on ${bg}`);
    }
  }
});

test('scoreboard text stays readable on any pair of colors', () => {
  assert.notEqual(inkOn('#ffffff'), inkOn('#000000'));
  const steps = ['00', '55', '80', 'aa', 'ff'];
  const colors = steps.flatMap(r => steps.flatMap(g => steps.map(b => '#' + r + g + b)));
  for (const panel of colors) for (const points of colors) {
    const { ink, muted, sets, serverInk, pointsInk } = boardPalette({ panel, points });
    for (const [text, background] of [[ink, panel], [serverInk, panel], [muted, sets], [pointsInk, points]]) {
      assert.ok(contrast(text, background) >= 3.9, `${text} on ${background}`);
    }
  }
});

test('every language has the same messages with the same arguments', () => {
  const read = language => JSON.parse(readFileSync(new URL(`../src/data/locales/${language}.json`, import.meta.url), 'utf8'));
  const english = read('en');
  for (const language of ['fr', 'de', 'es', 'it', 'pt-PT']) {
    const catalog = read(language);
    assert.deepEqual(Object.keys(catalog).sort(), Object.keys(english).sort(), language);
    for (const [key, text] of Object.entries(catalog)) assert.deepEqual(text.match(/\{\d+\}/g), english[key].match(/\{\d+\}/g), `${language} ${key}`);
  }
});

test('numbered advantages survive trims, reset by game, and follow the effective rule', () => {
  const data = JSON.parse(fixture);
  const values = [[3,3],[4,3],[3,3],[3,4],[3,3],[0,0],[3,3],[4,3],[0,0],[3,3],[4,3]];
  data.pointRule = 'STAR_POINT';
  data.ruleChanges = [{ atMs: 9, afterPoints: 9, pointRule: 'ADVANTAGE' }];
  data.points = values.map((points,i) => ({ id: String(i), atMs: i+1, winner: 'A',
    scoreAfter: { ...data.initial, points, decidingPoint: i === 4 } }));
  const match = parseVideoScore(JSON.stringify(data));
  assert.deepEqual(match.points.map(p => p.scoreAfter.pointKind), [
    undefined,'AD1',undefined,'AD2','SP',undefined,undefined,'AD1',undefined,undefined,undefined,
  ]);
  assert.equal(pointLabel(scoreAt(match, 4).state, 1), 'AD2');
  data.pointRule = 'GOLDEN_POINT';
  assert.equal(parseVideoScore(JSON.stringify(data)).points[4].scoreAfter.pointKind, 'GP');
  data.ruleChanges = [];
  data.pointRule = 'STAR_POINT';
  assert.equal(parseVideoScore(JSON.stringify(data)).points[7].scoreAfter.pointKind, 'AD1');
});

test('a deciding point is shown on both rows, with match and set opportunities taking priority', () => {
  const file = JSON.parse(fixture);
  file.initial = { ...file.initial, points: [3, 3], decidingPoint: true };
  for (const [pointRule, abbreviation, label] of [['STAR_POINT', 'SP', 'star'], ['GOLDEN_POINT', 'GP', 'golden']]) {
    const { initial, matchFormat } = parseVideoScore(JSON.stringify({ ...file, pointRule }));
    assert.deepEqual([0, 1].map(row => pointLabel(initial, row)), [abbreviation, abbreviation]);
    assert.equal(scoreMoment(initial, matchFormat, 0), label);
    assert.equal(scoreMoment({ ...initial, sets: [[4, 5]] }, matchFormat, 0), 'setPoint');
    assert.equal(scoreMoment({ ...initial, sets: [[3, 6], [4, 5]] }, matchFormat, 0), 'matchPoint');
    assert.equal(scoreMoment({ ...initial, points: null }, matchFormat, 0), undefined);
  }
});

test('break, set and match opportunities depend on the current score, format and known service', () => {
  const game = (sets, points, format = 'BEST_OF_THREE_TIEBREAK', server, tieBreak = false) =>
    scoreMoment({ sets, points, tieBreak, decidingPoint: false }, format, server);
  assert.equal(game([[1, 2]], [2, 3]), undefined);
  assert.equal(game([[1, 2]], [2, 3], undefined, 0), 'breakPoint');
  assert.equal(game([[1, 2]], [2, 3], undefined, 1), undefined);
  assert.equal(game([[5, 5]], [3, 3], undefined, 1), undefined);
  assert.equal(game([[5, 5]], [4, 3], undefined, 1), 'breakPoint');
  assert.equal(game([[6, 5]], [4, 3], undefined, 1), 'setPoint');
  assert.equal(game([[6, 4], [5, 2]], [3, 2]), 'matchPoint');
  assert.equal(game([[6, 4], [2, 5]], [0, 3]), 'setPoint');
  assert.equal(game([[6, 4], [5, 2]], [3, 2], 'THREE_FULL_SETS_TIEBREAK'), 'matchPoint');
  assert.equal(game([[6, 4], [6, 2], [4, 5]], [0, 3], 'THREE_FULL_SETS_TIEBREAK'), 'setPoint');
  assert.equal(game([[6, 4], [3, 6], [4, 5]], [0, 3]), 'matchPoint');
  assert.equal(game([[7, 6], [6, 5]], [4, 3]), 'matchPoint');
  assert.equal(game([[4, 3], [5, 2]], [3, 2]), 'setPoint');
  assert.equal(game([[6, 4], [6, 2], [5, 4]], [3, 2], 'THREE_FULL_SETS_TIEBREAK'), 'setPoint');
  assert.equal(game([[5, 2]], [3, 0], 'ONE_SET_NINE_GAMES'), undefined);
  assert.equal(game([[8, 7]], [3, 0], 'ONE_SET_NINE_GAMES'), 'matchPoint');
  assert.equal(game([[8, 7]], [3, 0], 'TIMED_GAMES', 0), undefined);
  assert.equal(game([[8, 7]], [3, 0], 'TIMED_GAMES', 1), 'breakPoint');
  assert.equal(game([[5, 4]], [3, 1], null), undefined);
  assert.equal(game([[6, 6]], [8, 8], undefined, 1, true), undefined);
  assert.equal(game([[6, 6]], [8, 6], undefined, 1, true), undefined);
  assert.equal(game([[6, 6]], [3, 0], undefined, 1, true), undefined);
  assert.equal(game([[6, 4], [6, 6]], [5, 6], undefined, 0, true), 'setPoint');
  assert.equal(game([[6, 4], [6, 6]], [9, 8], undefined, 1, true), 'matchPoint');
  assert.equal(game([[8, 8]], [5, 6], 'ONE_SET_NINE_GAMES', 0, true), 'matchPoint');
});

test('service rotation uses the current set, honors team-only records and changes after the first tie-break point', () => {
  const file = JSON.parse(fixture);
  file.serviceOrders = [{ set: 1, firstTeam: 'B', firstA: 1, firstB: 2 }, { set: 2, firstTeam: 'A' }];
  const { serviceOrders: orders, initial } = parseVideoScore(JSON.stringify(file));
  assert.deepEqual([0,1,2,3].map(game => nextServer({...initial,sets:[[game,0]]},orders)), [
    {team:1,player:1},{team:0,player:0},{team:1,player:0},{team:0,player:1},
  ]);
  const tb = { ...initial, sets: [[6,6]], tieBreak: true };
  assert.deepEqual([0,1,2,3,4,5].map(n => nextServer({...tb,points:[n,0]},orders).player), [1,0,0,0,0,1]);
  assert.deepEqual(nextServer({...initial,sets:[[6,4],[0,0]]},orders), {team:0,player:undefined});
  assert.equal(nextServer({...initial,points:null},orders), undefined);
  assert.equal(nextServer(initial,[]), undefined);
  for (const invalid of [[{set:1,firstTeam:'C'}], [{set:1,firstTeam:'A',firstA:0}], [orders[0],orders[0]]]) {
    assert.throws(() => parseVideoScore(JSON.stringify({...file,serviceOrders:invalid})));
  }
});

test('one table per set, one cumulative sample per player at each set end, no forced error penalty', () => {
  const parsed = parseVideoScore(JSON.stringify(completedMatch()));
  const [first, second, final] = recaps(parsed);
  assert.deepEqual(first, { set: 1, duration: 240000, games: [6, 0], points: [24, 0],
    breaks: { won: [3, 0], chances: [3, 0] }, winners: [12, 0], errors: [0, 6] });
  assert.equal(second.duration, 240000);
  assert.equal(second.breaks, undefined);
  assert.deepEqual(recaps(parsed, [{ set: 2, firstTeam: 'B' }])[1].breaks, first.breaks);
  assert.deepEqual(final, { duration: 485000, games: [[6, 0], [6, 0]],
    balances: [[0, 0, 0, 0], [6, 6, -6, 0], [12, 12, -12, 0]] });
  assert.deepEqual(parsed.matchInfo, completedMatch().matchInfo);
  assert.equal(recaps({ ...parsed, points: parsed.points.slice(0, -1) }).length, 1);
  assert.equal(recaps({ ...parsed, matchFormat: 'TIMED_GAMES' }).length, 0);
});

test('break opportunities count repeated advantages and deciding points, never a tie-break', () => {
  const parsed = parseVideoScore(JSON.stringify(completedMatch()));
  const states = parsed.points;
  states[0].scoreAfter.points = [3, 3];
  states[1].scoreAfter.points = [3, 4];
  states[2].scoreAfter.points = [3, 3];
  states[2].scoreAfter.decidingPoint = true;
  states[6].scoreAfter.tieBreak = true;
  assert.deepEqual(recaps(parsed)[0].breaks, { won: [2, 0], chances: [2, 2] });
});

test('old, partial and unclassified points never turn into invented zeros or a final chart', () => {
  const file = completedMatch();
  file.points[2].outcome = 'ERROR';
  const cards = recaps(parseVideoScore(JSON.stringify(file)));
  assert.equal(cards.length, 2);
  assert.equal(cards[0].errors, undefined);
  assert.deepEqual(cards[0].winners, [12, 0]);
  for (const point of file.points) { delete point.actor; delete point.outcome; }
  delete file.matchInfo;
  const legacy = recaps(parseVideoScore(JSON.stringify(file)));
  assert.equal(legacy.length, 2);
  assert.equal(legacy[0].winners, undefined);
  assert.deepEqual(legacy[1].points, [24, 0]);
});

test('reject inconsistent player, outcome, and booking values', () => {
  for (const change of [
    f => f.points[0].actor = 'B1', f => f.points[1].outcome = 'OTHER', f => delete f.points[0].actor,
    f => f.matchInfo.date = '2025-02-29', f => f.matchInfo.time = '24:00', f => f.matchInfo.provider = 'X',
    f => f.matchInfo.venue = 'a'.repeat(501),
    f => f.matchInfo.playerLevels = [], f => f.matchInfo.playerLevels.A1 = -1,
    f => f.matchInfo.playerLevels.B3 = 4, f => f.matchInfo.playerLevels.B2 = '4.3',
    f => f.matchInfo.playerLevels.A2 = null, f => delete f.matchInfo.provider,
  ]) {
    const file = completedMatch();
    change(file);
    assert.throws(() => parseVideoScore(JSON.stringify(file)), /invalid-score/);
  }
});

test('only a completed format unlocks the chart, including a nine-game set and three full sets', () => {
  const match = parseVideoScore(JSON.stringify(completedMatch()));
  const third = structuredClone(match.points.slice(24));
  match.matchFormat = 'THREE_FULL_SETS_TIEBREAK';
  assert.equal(recaps(match).length, 2);
  const boundary = match.points.at(-1).scoreAfter;
  boundary.sets.push([0, 0]);
  boundary.points = [0, 0];
  for (const point of third) {
    point.atMs += 240000;
    point.scoreAfter.sets.unshift([6, 0]);
  }
  match.points.push(...third);
  match.durationMs = 730000;
  assert.deepEqual(recaps(match)[3].balances[3], [18, 18, -18, 0]);
  const nine = parseVideoScore(JSON.stringify(completedMatch()));
  nine.matchFormat = 'ONE_SET_NINE_GAMES';
  nine.points = nine.points.slice(0, 36);
  for (const point of nine.points.slice(23)) {
    point.scoreAfter.sets = [[6 + point.scoreAfter.sets[1][0], 0]];
  }
  nine.points.at(-1).scoreAfter.points = null;
  assert.deepEqual(recaps(nine)[1].balances, [[0, 0, 0, 0], [9, 9, -9, 0]]);
});

test('levels keep the source, assigned slots and known zero, and old bookings still load', () => {
  const match = completedMatch();
  match.matchInfo.provider = 'PLAYTOMIC';
  match.matchInfo.playerLevels.B1 = 2.45;
  assert.deepEqual(parseVideoScore(JSON.stringify(match)).matchInfo, match.matchInfo);
  delete match.matchInfo.playerLevels;
  assert.deepEqual(parseVideoScore(JSON.stringify(match)).matchInfo, match.matchInfo);
});
