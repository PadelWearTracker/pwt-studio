import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseVideoScore, clipEndMs, durationText, elapsed, recordedMs, scoreAt, setsText } from '../src/lib/videoScore.ts';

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
