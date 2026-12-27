import assert from 'node:assert/strict';
import { completedMatch } from './completedMatch.mjs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { preview } from 'astro';
import {
  BufferSource, BufferTarget, EncodedPacketSink, EncodedVideoPacketSource, Input, MP4, Mp4OutputFormat, Output, WEBM,
} from 'mediabunny';
import { chromium } from 'playwright-core';

// Serve the Pages artifact under its real subdirectory. A root-only link would fail here.
const base = '/pwt-studio/';
const fixture = fileURLToPath(new URL('../examples/video_score_v1.json', import.meta.url));
const languages = ['en', 'fr', 'de', 'es', 'it', 'pt-PT'];
let server, browser, home;

before(async () => {
  server = await preview({ base, server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
  home = `http://127.0.0.1:${server.port}${base}`;
  browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
});
after(async () => {
  try { await browser?.close(); } finally { await server?.stop(); }
});

/** Colors at the given positions in the video offered for download. */
const framePixels = (page, positions, time = 1, alpha = false) => page.locator('#download').evaluate(async (link, { positions, time, alpha }) => {
  const video = document.createElement('video');
  video.muted = true;
  video.src = link.href;
  // Seeking guarantees a painted frame; right after loading, the canvas can still receive black.
  await new Promise((resolve, reject) => { video.onloadeddata = resolve; video.onerror = reject; });
  await new Promise(resolve => { video.onseeked = resolve; video.currentTime = time; });
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(video, 0, 0);
  return positions.map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data.slice(0, alpha ? 4 : 3)]);
}, { positions, time, alpha });
/** Video encoding shifts colors slightly. */
const near = (actual, expected) => assert.ok(actual.every((value, i) => Math.abs(value - expected[i]) <= 12), `${actual} is not close to ${expected}`);

test('all six language links, the example file and licensing notices work under the project prefix', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(home);
  for (const language of languages) {
    await page.locator(`nav a[hreflang="${language}"]`).click();
    assert.equal(page.url(), `${home}${language.toLowerCase()}/studio/`);
    assert.equal(await page.locator('html').getAttribute('lang'), language);
    assert.equal(await page.locator('nav a[aria-current="page"]').getAttribute('hreflang'), language);
    const example = await page.locator('a[download="video_score_v1.json"]').getAttribute('href');
    assert.equal(example, `${base}examples/video_score_v1.json`);
    const response = await page.request.get(new URL(example, home).href);
    assert.equal(await response.text(), await readFile(fixture, 'utf8'));
    assert.equal(await page.locator('footer a').getAttribute('href'), `${base}notices.txt`);
  }
  const notice = await (await page.request.get(home + 'notices.txt')).text();
  assert.match(notice, /Copyright \(c\) 2026 David \(PadelWearTracker\)/);
  assert.match(notice, /mediabunny-1\.66\.7\.tgz/);
  const licenses = await (await page.request.get(home + 'third-party-licenses.txt')).text();
  assert.match(licenses, /Mozilla Public License Version 2\.0/);
});

test('name formats appear after a successful import and reach the export', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addInitScript(() => {
    const draw = CanvasRenderingContext2D.prototype.fillText;
    window.drawnNames = [];
    CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
      window.drawnNames.push([this.canvas.isConnected, text]);
      return draw.call(this, text, ...args);
    };
  });
  await page.goto(home + 'fr/studio/');
  const format = value => page.locator(`input[name="name-format"][value="${value}"]`);
  const drew = (name, preview = true) => page.waitForFunction(([text, onPage]) =>
    window.drawnNames.some(([connected, drawn]) => connected === onPage && drawn === text), [name, preview]);
  await drew('L. VEGA');
  const example = page.locator('#score-example');
  const choices = page.locator('#name-format');
  assert.equal(await example.isVisible(), true);
  assert.equal(await choices.isVisible(), false);
  await page.locator('#try-demo').click();
  await choices.waitFor();
  assert.equal(await example.isVisible(), false);
  assert.equal(await format('given').isChecked(), true);
  const player = page.locator('.player-name').first();
  await page.check('[name=board-layout][value=player]');
  await player.fill('Lucía Fernández Ruiz');
  await drew('L. FERNÁNDEZ RUIZ');
  await player.fill('Émilie de Souza');
  await format('family').check();
  await drew('ÉMILIE D.');
  await page.locator('#tab-export').click();
  await page.selectOption('#overlay-format', 'mp4');
  await page.locator('#generate').click();
  await page.locator('#download').waitFor();
  await drew('ÉMILIE D.', false);
  assert.equal(await page.locator('#download').evaluate(async link => {
    const video = document.createElement('video');
    video.src = link.href;
    await new Promise((resolve, reject) => { video.onloadedmetadata = resolve; video.onerror = reject; });
    return video.videoHeight;
  }), 360);
  await page.locator('#tab-board').click();
  await format('full').check();
  await drew('ÉMILIE DE SOUZA');
  assert.equal(await page.locator('#download').getAttribute('href'), null);
  assert.equal(await player.inputValue(), 'Émilie de Souza');
  await page.locator('#replace-file').setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await page.locator('#file-status').filter({ hasText: /\S/ }).waitFor();
  assert.equal(await example.isVisible(), false);
  assert.equal(await choices.isVisible(), true);
  assert.equal(await player.inputValue(), 'Émilie de Souza');
  await page.locator('#replace-file').setInputFiles(fixture);
  await page.locator('#file-name').filter({ hasText: 'video_score_v1.json' }).waitFor();
  assert.equal(await player.inputValue(), '', 'demo edits do not become personal defaults');
  assert.equal(await format('full').isChecked(), true);
});

test('the preview draws score changes, and the download starts at the selected point', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(home + 'en/studio/');
  await page.locator('#score-file').setInputFiles(fixture);
  const board = page.locator('#score-board');
  await board.waitFor({ state: 'visible' });
  const firstFrame = await board.evaluate(canvas => ({
    width: canvas.width,
    height: canvas.height,
    panel: [...canvas.getContext('2d').getImageData(10, 130, 1, 1).data],
    points: [...canvas.getContext('2d').getImageData(1022, 130, 1, 1).data],
  }));
  assert.deepEqual(firstFrame, { width: 1032, height: 268, panel: [247, 245, 239, 255], points: [230, 204, 152, 255] });
  const pixels = () => board.evaluate(canvas => canvas.toDataURL());
  const initial = await pixels();
  await page.locator('#next-point').click();
  assert.match(await page.locator('#score-description').textContent(), /Team A.*points · 15/i);
  assert.notEqual(await pixels(), initial);

  await page.locator('#trim-start').evaluate(input => {
    input.value = '5000';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.locator('#tab-export').click();
  await page.selectOption('#overlay-format', 'mp4');
  await page.locator('#generate').click();
  const downloadEvent = page.waitForEvent('download');
  await page.locator('#download').click();
  const download = await downloadEvent;
  assert.equal(download.suggestedFilename(), 'scoreboard-5000ms.mp4');
  assert.equal(await download.failure(), null);
  const bytes = await readFile(await download.path());
  const input = new Input({ formats: [MP4], source: new BufferSource(bytes) });
  try {
    const video = await input.getPrimaryVideoTrack();
    assert.ok(video);
    assert.equal(await video.getCodec(), 'avc');
    assert.equal(await video.getDisplayWidth(), 1032);
    assert.equal(await video.getDisplayHeight(), 200);
    assert.equal(await input.computeDuration(), 25);
  } finally { input.dispose(); }
});

test('a late trim keeps a steady frame rate and each rally on the match clock through the final score', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(home + 'fr/studio/');
  const match = JSON.parse(await readFile(fixture, 'utf8'));
  match.durationMs = 5_478_000;
  const start = match.durationMs - 21_000;
  // A short tail of a long recording, with fractional frame boundaries and a very brief final hold.
  const times = [12_001, 15_802, 20_999];
  match.points.forEach((point, i) => { point.atMs = start + times[i]; });
  match.points.at(-1).scoreAfter = { ...match.initial, sets: [[6, 3], [4, 6], [7, 5]], points: null };
  await page.locator('#score-file').setInputFiles({
    name: 'rallies.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(match)),
  });
  await page.locator('#trim-start').evaluate((input, start) => {
    input.value = String(start);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, start);
  await page.locator('#tab-export').click();
  await page.selectOption('#overlay-format', 'mp4');
  await page.locator('#generate').click();
  const saved = page.waitForEvent('download');
  await page.locator('#download').click();
  const bytes = await readFile(await (await saved).path());
  const input = new Input({ formats: [MP4], source: new BufferSource(bytes) });
  try {
    const video = await input.getPrimaryVideoTrack();
    const scale = await video.getTimeResolution();
    assert.equal(await input.computeDuration(), 21);
    const packets = new EncodedPacketSink(video);
    for (const frame of [361, 475, 629]) {
      const key = await packets.getKeyPacket((frame + 0.5) / 30);
      assert.equal(key.timestamp, frame / 30);
    }
    // Some readers reconstruct durations from presentation times, masking a broken MP4
    // decode timeline. Check the actual time-to-sample table of this single-track overlay.
    const stts = bytes.indexOf('stts');
    assert.ok(stts > 0);
    const runs = Array.from({ length: bytes.readUInt32BE(stts + 8) }, (_, i) => [
      bytes.readUInt32BE(stts + 12 + 8 * i), bytes.readUInt32BE(stts + 16 + 8 * i) / scale,
    ]);
    assert.deepEqual(runs, [[630, 1 / 30]]);
    // The light points panel disappears when scoring ends.
    const [before] = await framePixels(page, [[1022, 130]], 20.9);
    const [end] = await framePixels(page, [[1022, 130]], 20.99);
    near(before, [230, 204, 152]);
    near(end, [51, 51, 51]);
  } finally { input.dispose(); }
});

test('theme, layout and flag visibility are remembered without changing the saved country', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(home + 'fr/studio/');
  await page.locator('#score-file').setInputFiles(fixture);
  const style = page.locator('#board-style');
  const flags = page.locator('#show-flags');
  const country = page.locator('.player-flag').first();
  const board = page.locator('#score-board');
  await board.waitFor();
  assert.deepEqual(await style.locator('option:enabled').allTextContents(), ['Ivoire & champagne', 'Carbone', 'PWT']);
  assert.equal(await style.inputValue(), 'ivory');
  assert.equal(await page.isChecked('[name=board-layout][value=team]'), true);
  await style.selectOption('pwt');
  await country.selectOption('CH');
  await page.check('[name=board-layout][value=player]');
  assert.equal(await board.getAttribute('height'), '428');
  const preview = () => board.evaluate(canvas => canvas.toDataURL());
  const withFlag = await preview();
  await flags.uncheck();
  assert.equal(await country.isVisible(), false);
  assert.notEqual(await preview(), withFlag);
  await page.reload();
  await page.locator('#score-file').setInputFiles(fixture);
  await board.waitFor();
  assert.equal(await style.inputValue(), 'pwt');
  assert.equal(await flags.isChecked(), false);
  assert.equal(await board.getAttribute('height'), '428');
  await flags.check();
  assert.equal(await country.inputValue(), 'CH');
  assert.equal(await preview(), withFlag);
  await page.locator('#reset-colors').click();
  assert.equal(await style.inputValue(), 'ivory');
  assert.equal(await board.getAttribute('height'), '428');
});

test('partners from the same country share a flag only when sharing a line', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(home + 'fr/studio/');
  await page.locator('#try-demo').click();
  const preview = () => page.locator('#score-board').evaluate(canvas => canvas.toDataURL());
  const partner = page.locator('.player-flag').nth(1);
  await partner.selectOption('');
  const firstFlag = await preview();
  await partner.selectOption('FR');
  assert.equal(await preview(), firstFlag);
  await page.check('[name=board-layout][value=player]');
  const bothFlags = await preview();
  await partner.selectOption('');
  assert.notEqual(await preview(), bothFlags);
});

test('legacy color preferences keep custom colors and name format', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addInitScript(() => localStorage.setItem('pwt-studio.appearance', JSON.stringify({
    panel: '#112b53', points: '#79e1e5', format: 'full', marker: 'dot',
  })));
  await page.goto(home + 'en/studio/');
  await page.locator('#try-demo').click();
  assert.equal(await page.locator('#board-style').inputValue(), 'custom');
  assert.equal(await page.locator('#panel-color').inputValue(), '#112b53');
  assert.equal(await page.locator('#points-color').inputValue(), '#79e1e5');
  assert.ok(await page.isChecked('[name=name-format][value=full]'));
  assert.ok(await page.isChecked('[name=board-layout][value=team]'));
  assert.ok(await page.isChecked('#show-flags'));
  assert.equal(await page.locator('[name=service-marker]').count(), 0);
  await page.uncheck('#show-flags');
  assert.equal(await page.evaluate(() => 'marker' in JSON.parse(localStorage.getItem('pwt-studio.appearance'))), false);
});

test('the gold PWT logo stays before the score for either server or a serving pair', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addInitScript(() => localStorage.setItem('pwt-studio.appearance', JSON.stringify({
    panel: '#f7f5ef', points: '#e6cc98', marker: 'name',
  })));
  await page.goto(home + 'fr/studio/');
  await page.locator('#score-file').setInputFiles(fixture);
  await page.locator('.player-name').nth(0).fill('Martin');
  await page.locator('.player-name').nth(1).fill('Vega');
  const board = page.locator('#score-board');
  const markers = () => board.evaluate(canvas => {
    const ctx = canvas.getContext('2d');
    let gold = 0, logo = 0, logoY = 0;
    const area = ctx.getImageData(0, 0, 812, (canvas.height - 68) / 2);
    for (let i = 0; i < area.data.length; i += 4) {
      const x = (i / 4 % area.width) / 2;
      const [r, g, b] = area.data.subarray(i, i + 3);
      if (r === 128 && g === 84 && b === 0) gold = Math.max(gold, x);
      if (r === 160 && g === 109 && b === 16) {
        logo = Math.max(logo, x);
        logoY = Math.floor(i / 4 / area.width) / 2;
      }
    }
    return { gold, logo, logoY };
  });
  assert.deepEqual(await markers(), { gold: 0, logo: 0, logoY: 0 });
  await page.locator('.service-settings summary').click();
  const order = page.locator('.service-set').first().locator('select');
  await order.first().selectOption('A');
  const pair = await markers();
  assert.equal(pair.gold, 0);
  assert.ok(pair.logo > 389 && pair.logo < 395);
  for (const layout of ['team', 'player']) {
    await page.check(`[name=board-layout][value=${layout}]`);
    for (const slot of ['1', '2']) {
      await order.nth(1).selectOption(slot);
      const { gold, logo, logoY } = await markers();
      assert.ok(Math.abs(logo - pair.logo) <= 1);
      assert.ok(gold > 50);
      if (layout === 'team') assert.equal(gold < 150, slot === '1');
      else assert.equal(logoY < 45, slot === '1');
    }
  }
});

test('chosen colors reach the preview and the exported scoreboard, and can be reset', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(home + 'en/studio/');
  await page.locator('#score-file').setInputFiles(fixture);
  const board = page.locator('#score-board');
  await board.waitFor({ state: 'visible' });
  const colors = () => board.evaluate(canvas => [10, 1022].map(x => [...canvas.getContext('2d').getImageData(x, 130, 1, 1).data.slice(0, 3)]));
  const standard = await colors();
  await page.locator('#panel-color').fill('#ffffff');
  await page.locator('#points-color').fill('#202080');
  assert.deepEqual(await colors(), [[255, 255, 255], [32, 32, 128]]);

  await page.locator('#tab-export').click();
  await page.locator('#generate').click();
  await page.locator('#download').waitFor({ state: 'visible' });
  const exported = await framePixels(page, [[10, 130], [1022, 130]]);
  near(exported[0], [255, 255, 255]);
  near(exported[1], [32, 32, 128]);

  await page.locator('#tab-board').click();
  await page.locator('#reset-colors').click();
  assert.deepEqual(await colors(), standard);
  assert.equal(await page.locator('#download').getAttribute('href'), null, 'a video in the old colors is no longer offered');
});

test('marks set at the current point select the part to export, and a mark past the other starts again', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(home + 'en/studio/');
  await page.locator('#score-file').setInputFiles(fixture);
  await page.locator('#tab-trim').click();
  const selection = async () => [await page.locator('#trim-start').inputValue(), await page.locator('#trim-end').inputValue()];
  assert.equal(await page.locator('#end-here').isDisabled(), true);
  await page.locator('#next-point').click();
  await page.locator('#end-here').click();
  assert.deepEqual(await selection(), ['0', '5000']);
  await page.locator('#next-point').click();
  await page.locator('#start-here').click();
  assert.deepEqual(await selection(), ['15000', '30000']);
  await page.locator('#previous-point').click();
  await page.locator('#end-here').click();
  assert.deepEqual(await selection(), ['0', '5000']);
  assert.match(await page.locator('#export-duration').textContent(), /0:05/);
});

test('the tab follows the service team and deciding rule, with no permanent header', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addInitScript(() => {
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
      if (this.canvas.id === 'score-board') {
        window.boardText ??= [];
        window.boardText.push(text);
      }
      return fillText.call(this, text, ...args);
    };
  });
  await page.goto(home + 'fr/studio/');
  const data = JSON.parse(await readFile(fixture, 'utf8'));
  data.initial.points = [2, 3];
  data.pointRule = 'GOLDEN_POINT';
  data.points[0].scoreAfter = { ...data.initial, points: [3, 3], decidingPoint: true };
  data.points.length = 1;
  const load = async (input, name) => {
    await page.locator(input).setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
    await page.locator('#file-name').filter({ hasText: name }).waitFor();
  };
  await load('#score-file', 'golden.json');
  const text = () => page.evaluate(() => window.boardText.slice(-3));
  await page.locator('.service-settings summary').click();
  const first = page.locator('.service-set select').first();
  await first.selectOption('A');
  assert.deepEqual(await text(), ['30', '40', 'BREAK POINT']);
  assert.match(await page.locator('#score-description').textContent(), /^Balle de break/);
  assert.match(await page.locator('#playhead').getAttribute('aria-valuetext'), /Balle de break/);
  await first.selectOption('B');
  assert.deepEqual(await text(), ['0', '30', '40']);
  await page.locator('#next-point').click();
  assert.deepEqual(await text(), ['GP', 'GP', 'GOLDEN POINT']);
  data.pointRule = 'STAR_POINT';
  await load('#replace-file', 'star.json');
  await page.locator('#next-point').click();
  assert.deepEqual(await text(), ['SP', 'SP', 'STAR POINT']);
  assert.doesNotMatch(await page.locator('#playhead').getAttribute('aria-valuetext'), /SP–SP/);
});

test('a tie-break tab appears and clears in the preview, standalone MP4 and finished video', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(home + 'en/studio/');
  const data = JSON.parse(await readFile(fixture, 'utf8'));
  const tie = a => ({ sets: [[6, 4], [6, 6]], points: [a, 6], tieBreak: true, decidingPoint: false });
  data.initial = tie(5);
  const end = { sets: [[6, 4], [7, 6]], points: null, tieBreak: false, decidingPoint: false };
  data.points = data.points.map(({ id, atMs }, i) => ({ id, atMs, winner: 'A', scoreAfter: [tie(6), tie(7), end][i] }));
  data.serviceOrders = [{ set: 2, firstTeam: 'A', firstA: 1, firstB: 2 }];
  await page.locator('#score-file').setInputFiles({ name: 'tie.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
  await page.locator('#export-kind').waitFor();
  assert.equal(await page.locator('input[value="scoreboard"]').isChecked(), true);
  const board = page.locator('#score-board');
  const description = page.locator('#score-description');
  const geometry = () => board.evaluate(canvas => [
    canvas.height, canvas.getContext('2d').getImageData(600, canvas.height - 16, 1, 1).data[3],
  ]);
  assert.match(await description.textContent(), /^Set point/);
  assert.deepEqual(await geometry(), [268, 0]);
  await page.locator('input[value="finished"]').check();
  assert.deepEqual(await geometry(), [268, 0]);
  await page.locator('#next-point').click();
  assert.deepEqual(await geometry(), [200, 255]);
  await page.locator('#next-point').click();
  assert.match(await description.textContent(), /^Match point/);
  assert.deepEqual(await geometry(), [268, 0]);
  await page.locator('#next-point').click();
  assert.doesNotMatch(await description.textContent(), /Match point|Serving/);
  assert.deepEqual(await geometry(), [200, 255]);
  for (let i = 0; i < 3; i++) await page.locator('#previous-point').click();
  await page.locator('input[value="scoreboard"]').check();
  assert.deepEqual(await geometry(), [268, 0]);

  // Studio's own export is a valid landscape clip: 30 seconds, no sound.
  await page.locator('#tab-export').click();
  await page.selectOption('#overlay-format', 'mp4');
  assert.deepEqual(await geometry(), [200, 255]);
  await page.locator('#generate').click();
  const clipEvent = page.waitForEvent('download');
  await page.locator('#download').click();
  const clip = await (await clipEvent).path();
  const tab = [[16, 176], [600, 176]];
  const [label, beside] = await framePixels(page, tab);
  near(label, [247, 245, 239]);
  near(beside, [51, 51, 51]);
  near((await framePixels(page, tab, 6))[1], [247, 245, 239]);
  await page.locator('#tab-sync').click();
  await page.locator('#clip-file').setInputFiles({ name: 'clip.mp4', mimeType: 'video/mp4', buffer: await readFile(clip) });
  await page.locator('#video-format').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#generate').isDisabled(), true);
  assert.notEqual(await page.locator('#export-note').textContent(), '');

  await page.locator('#align-clip').click();
  // The clip is a wide scoreboard, so the top of a landscape frame is black around the score.
  await page.locator('input[value="landscape"]').check();
  const left = () => page.locator('#preview').evaluate(preview =>
    Math.round(1920 * (preview.querySelector('canvas').getBoundingClientRect().left - preview.getBoundingClientRect().left) / preview.clientWidth));
  assert.equal(await left(), 24);
  await page.locator('input[value="small"]').check();
  assert.equal(await left(), 12);
  await page.locator('#tab-export').click();
  await page.locator('#generate').click();
  await page.locator('#download').waitFor({ state: 'visible' });
  const [outside, inside, rightOfBoard] = await framePixels(page, [[6, 60], [18, 60], [430, 60]]);
  near(outside, [0, 0, 0]);
  near(inside, [247, 245, 239]);
  near(rightOfBoard, [0, 0, 0]);
  const underScore = [[18, 104], [290, 104]];
  const [setPoint, court] = await framePixels(page, underScore);
  near(setPoint, [247, 245, 239]);
  near(court, [0, 0, 0]);
  for (const [time, visible] of [[6, false], [16, true], [26, false]]) {
    const [below] = await framePixels(page, underScore, time);
    near(below, visible ? [247, 245, 239] : [0, 0, 0]);
  }

  await page.locator('#tab-sync').click();
  await page.locator('input[value="vertical"]').check();
  assert.equal(await page.locator('#edge-distance').isVisible(), false);
  assert.equal(await page.locator('#framing').isVisible(), true);
  await page.locator('#tab-export').click();
  await page.locator('#generate').click();
  const finishedEvent = page.waitForEvent('download');
  await page.locator('#download').click();
  const finished = await finishedEvent;
  assert.equal(finished.suggestedFilename(), 'match-with-score.mp4');
  const input = new Input({ formats: [MP4], source: new BufferSource(await readFile(await finished.path())) });
  try {
    const video = await input.getPrimaryVideoTrack();
    assert.equal(await video.getCodec(), 'avc');
    assert.deepEqual([await video.getDisplayWidth(), await video.getDisplayHeight()], [1080, 1920]);
    assert.ok(Math.abs(await input.computeDuration() - 30) < 0.1);
  } finally { input.dispose(); }

  await page.locator('#export-kind label').last().click();
  await page.locator('#tab-export').click();
  await page.locator('#generate').click();
  const overlayEvent = page.waitForEvent('download');
  await page.locator('#download').click();
  assert.equal((await overlayEvent).suggestedFilename(), 'scoreboard-overlay.mp4');
});

test('a WebM export keeps the court visible beside and between break point tabs', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(home + 'fr/studio/');
  await page.locator('#try-demo').click();
  await page.locator('#tab-export').click();
  assert.equal(await page.inputValue('#overlay-format'), 'webm');
  await page.locator('#generate').click();
  await page.waitForSelector('#download:visible, #studio-status.error');
  assert.equal(await page.locator('#studio-status.error').count(), 0, await page.locator('#studio-status').textContent());
  assert.match(await page.locator('#download').innerText(), /WebM/);
  const event = page.waitForEvent('download');
  await page.locator('#download').click();
  const download = await event;
  assert.equal(download.suggestedFilename(), 'bandeau-score.webm');
  const input = new Input({ formats: [WEBM], source: new BufferSource(await readFile(await download.path())) });
  try {
    const track = await input.getPrimaryVideoTrack();
    assert.equal(await track.getCodec(), 'vp9');
    assert.deepEqual([await track.getDisplayWidth(), await track.getDisplayHeight()], [1032, 268]);
    let frames = 0;
    for await (const packet of new EncodedPacketSink(track).packets()) {
      assert.ok(packet.sideData.alpha?.length);
      assert.ok(Math.abs(packet.timestamp - frames / 30) < 0.001);
      frames++;
    }
    assert.equal(frames, 180 * 30);
  } finally { input.dispose(); }
  const sample = [[8, 24], [16, 236], [600, 236]];
  // Decode repeated groups and each change between the tab and a clear background.
  for (const [time, visible] of [[1, true], [7, true], [9, false], [26, true], [38, false]]) {
    const [panel, tab, beside] = await framePixels(page, sample, time, true);
    near(panel, [247, 245, 239, 255]);
    if (visible) near(tab, [247, 245, 239, 255]);
    else assert.ok(tab[3] < 5, String(tab));
    assert.ok(beside[3] < 5, String(beside));
  }
  await page.selectOption('#overlay-format', 'mp4');
  assert.equal(await page.locator('#download').getAttribute('href'), null);
});

test('a browser without VP9 keeps the standalone MP4 available', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addInitScript(() => {
    const check = VideoEncoder.isConfigSupported.bind(VideoEncoder);
    VideoEncoder.isConfigSupported = config => config.codec.startsWith('vp09')
      ? Promise.resolve({ supported: false }) : check(config);
  });
  await page.goto(home + 'en/studio/');
  await page.locator('#try-demo').click();
  await page.locator('#tab-export').click();
  assert.equal(await page.inputValue('#overlay-format'), 'mp4');
  assert.equal(await page.locator('#overlay-format option[value=webm]').isDisabled(), true);
  assert.ok(await page.locator('#generate').isEnabled());
});

test('a browser without an encoder can preview the score and explains why export is unavailable', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addInitScript(() => { delete window.VideoEncoder; });
  await page.goto(home + 'en/studio/');
  await page.locator('#score-file').setInputFiles(fixture);
  await page.locator('#score-board').waitFor({ state: 'visible' });
  await page.locator('#tab-export').click();
  await page.locator('#studio-status.error').waitFor();
  assert.match(await page.locator('#studio-status').innerText(), /H\.264/);
  assert.equal(await page.locator('#generate').isDisabled(), true);
  assert.equal(await page.locator('#download').isVisible(), false);
});

test('player flags and the recorded or manually supplied server reach the MP4 and reset on import', async t => {
  const page = await browser.newPage(); t.after(() => page.close());
  await page.goto(home + 'en/studio/');
  const data = JSON.parse(await readFile(fixture, 'utf8'));
  data.serviceOrders = [{ set: 1, firstTeam: 'A', firstA: 2 }];
  await page.locator('#score-file').setInputFiles({name:'service.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
  const player = page.locator('.player-name').nth(1);
  await player.fill('Fernández Ruiz');
  await page.locator('.player-flag').nth(1).selectOption('FR');
  const description = page.locator('#score-description');
  assert.match(await description.textContent(), /Serving · Fernández Ruiz/);
  const flagX = await page.locator('#score-board').evaluate(canvas => {
    const ctx = canvas.getContext('2d');
    ctx.font = '700 24px Arial, sans-serif';
    return Math.round(12 + ctx.measureText('A1').width + ctx.measureText(' / ').width);
  });
  await page.locator('#tab-export').click();
  await page.selectOption('#overlay-format', 'mp4');
  await page.locator('#generate').click();
  await page.locator('#download').waitFor({ state:'visible' });
  const [logo, blue, white, red] = await framePixels(page, [
    [746, 46], ...[4, 12, 20].map(dx => [(flagX + dx) * 2, 50]),
  ]);
  assert.ok(logo[0] > logo[2] + 85 && logo[1] < 160, String(logo));
  assert.ok(blue[2] > blue[0] + 70 && red[0] > red[1] + 70);
  near(white, [255, 255, 255]);

  await page.locator('#tab-board').click();
  await page.locator('#replace-file').setInputFiles(fixture);
  await page.locator('#file-name').filter({ hasText: 'video_score_v1.json' }).waitFor();
  assert.equal(await player.inputValue(), '');
  assert.equal(await page.locator('.player-flag').nth(1).inputValue(), '');
  assert.doesNotMatch(await description.textContent(), /Serving/);
  await page.locator('.service-settings summary').click();
  const order = page.locator('.service-set').first().locator('select');
  await order.nth(0).selectOption('B');
  assert.match(await description.textContent(), /Serving · Team B/);
  await order.nth(2).selectOption('1');
  assert.match(await description.textContent(), /Serving · Left opponent/);
});

test('the flag list suggests likely countries, names home nations and remembers the watch wearer', async t => {
  const context = await browser.newContext({ locale: 'fr-FR' });
  const page = await context.newPage(); t.after(() => context.close());
  const url = home + 'fr/studio/';
  // The hosted Studio permits images from its own origin only.
  await page.route(url, async route => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': "img-src 'self'" } });
  });
  await page.goto(url);
  await page.locator('#score-file').setInputFiles(fixture);
  await page.locator('#workspace').waitFor();
  const flag = page.locator('.player-flag');
  const suggested = (i) => flag.nth(i).locator('optgroup').first().locator('option').evaluateAll(options => options.map(o => o.value));
  assert.equal((await suggested(1))[0], 'FR');
  assert.equal(await flag.nth(1).locator('option[value="GB-SCT"]').last().textContent(), 'Écosse');
  assert.equal(await flag.nth(1).locator('option[value="PC"], option[value="AQ"]').count(), 0);

  // The country name starts after the rectangular flag, whatever the browser does with native lists.
  await flag.nth(0).selectOption('JP');
  const [iconRight, textLeft] = await flag.nth(0).evaluate(select => [
    select.previousElementSibling.getBoundingClientRect().right,
    select.getBoundingClientRect().left + parseFloat(getComputedStyle(select).paddingLeft),
  ]);
  assert.ok(textLeft >= iconRight + 4, `text starts at ${textLeft}, flag ends at ${iconRight}`);
  assert.equal((await suggested(2))[0], 'JP');
  await page.locator('.service-settings summary').click();
  for (const select of [flag.nth(0), page.locator('.service-set select').first()]) {
    const [appearance, background, arrowWidth] = await select.evaluate(control => [
      getComputedStyle(control).appearance,
      getComputedStyle(control).backgroundImage,
      parseFloat(getComputedStyle(control.parentElement, '::after').borderRightWidth),
    ]);
    assert.equal(appearance, 'none');
    assert.equal(background, 'none');
    assert.ok(arrowWidth > 0, 'the select retains a dropdown arrow');
  }

  await page.locator('.player-name').nth(0).fill('Inès Martin');
  await page.locator('.player-name').nth(1).fill('Lucía Ruiz');
  await page.reload();
  await page.locator('#score-file').setInputFiles(fixture);
  await page.locator('#workspace').waitFor();
  assert.equal(await page.locator('.player-name').nth(0).inputValue(), 'Inès Martin');
  assert.equal(await flag.nth(0).inputValue(), 'JP');
  assert.equal(await page.locator('.player-name').nth(1).inputValue(), '');
  assert.match(await page.locator('#score-description').textContent(), /Inès Martin/);
});

test('a full scoreboard export can be canceled without offering a partial file', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(home + 'en/studio/');
  const match = JSON.parse(await readFile(fixture, 'utf8'));
  match.durationMs = 5_478_000;
  match.points = Array.from({ length: 180 }, (_, i) => ({
    ...match.points[i % 3], id: String(i), atMs: (i + 1) * 30_000,
  }));
  await page.locator('#score-file').setInputFiles({
    name: 'match.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(match)),
  });
  await page.locator('#tab-export').click();
  await page.locator('#generate').click();
  await page.waitForFunction(() => document.querySelector('#export-progress').value > 0);
  await page.locator('#cancel-export').click();
  await page.locator('#studio-status').filter({ hasText: /canceled/i }).waitFor();
  assert.equal(await page.locator('#download').getAttribute('href'), null);
  assert.equal(await page.locator('#generate').isEnabled(), true);
});

// Keep the long file-writing test small. Stretch a real key frame into four stills
// instead of encoding and converting two hours of ordinary video in the test suite.
async function twoHourClip(bytes) {
  const input = new Input({ formats: [MP4], source: new BufferSource(bytes) });
  try {
    const track = await input.getPrimaryVideoTrack();
    const frame = await new EncodedPacketSink(track).getFirstKeyPacket();
    const decoderConfig = await track.getDecoderConfig();
    const target = new BufferTarget();
    const output = new Output({ target, format: new Mp4OutputFormat() });
    const source = new EncodedVideoPacketSource('avc');
    output.addVideoTrack(source);
    await output.start();
    for (const [timestamp, duration] of [[0, 10], [10, 3590], [3600, 3500], [7100, 100]]) {
      await source.add(frame.clone({ timestamp, duration }), { decoderConfig });
    }
    await output.finalize();
    return Buffer.from(target.buffer);
  } finally { input.dispose(); }
}

test('long finished videos stream to a local file, with a device fallback and atomic cancellation', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const data = JSON.parse(await readFile(fixture, 'utf8'));
  data.durationMs = 7_200_000;
  data.points.forEach((point, i) => { point.atMs = [10_000, 3_600_000, 7_100_000][i]; });
  // Exercise real file writes in the isolated browser's private filesystem. Only the native picker is replaced.
  await page.addInitScript(() => {
    window.showSaveFilePicker = async () => {
      if (window.action === 'dismiss') throw new DOMException('cancel', 'AbortError');
      const directory = await navigator.storage.getDirectory();
      const handle = await directory.getFileHandle('scored.mp4', { create: true });
      window.output = handle;
      if (window.action === 'cancel' || window.action === 'full') {
        const createWritable = handle.createWritable.bind(handle);
        handle.createWritable = async () => {
          const writer = await createWritable();
          if (window.action === 'cancel') document.querySelector('#cancel-export').click();
          else writer.write = async () => { throw new DOMException('disk full', 'QuotaExceededError'); };
          return writer;
        };
      }
      return handle;
    };
  });
  await page.goto(home + 'en/studio/');
  await page.locator('#score-file').setInputFiles({
    name: 'long.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
  });
  await page.locator('#tab-trim').click();
  await page.locator('#next-point').click();
  await page.locator('#end-here').click();
  await page.locator('#tab-export').click();
  await page.selectOption('#overlay-format', 'mp4');
  await page.locator('#generate').click();
  const event = page.waitForEvent('download');
  await page.locator('#download').click();
  const clip = await twoHourClip(await readFile(await (await event).path()));
  await page.locator('#tab-sync').click();
  await page.locator('#clip-file').setInputFiles({ name: 'original.mp4', mimeType: 'video/mp4', buffer: clip });
  await page.locator('#align-clip').click();
  await page.locator('#tab-export').click();
  await page.locator('#resolution').selectOption('720');
  assert.match(await page.locator('#estimate').textContent(), /3\.6.*5\.4/);
  assert.ok(await page.locator('#save-hint').isVisible());
  const run = async (action, expected) => {
    await page.evaluate(action => { window.action = action; }, action);
    await page.locator('#generate').click();
    await page.locator('#studio-status').filter({ hasText: expected }).waitFor();
  };
  await run('dismiss', /canceled/i);
  await run('save', /Video saved/);
  const savedFile = () => page.evaluate(async () => Array.from(new Uint8Array(await (await window.output.getFile()).arrayBuffer())));
  const saved = await savedFile();
  const input = new Input({ formats: [MP4], source: new BufferSource(Uint8Array.from(saved)) });
  try {
    const track = await input.getPrimaryVideoTrack();
    assert.deepEqual([await track.getDisplayWidth(), await track.getDisplayHeight()], [1280, 720]);
    assert.ok(Math.abs(await input.computeDuration() - 7200) < 0.1);
  } finally { input.dispose(); }
  await run('cancel', /canceled/i);
  assert.deepEqual(await savedFile(), saved, 'a cancelled conversion must leave the old file intact');
  await run('full', /Export failed/);
  assert.deepEqual(await savedFile(), saved, 'a failed write must leave the old file intact');

  const fallback = await browser.newPage();
  t.after(() => fallback.close());
  await fallback.addInitScript(() => { delete window.showSaveFilePicker; });
  await fallback.goto(home + 'en/studio/');
  await fallback.locator('#score-file').setInputFiles(fixture);
  await fallback.locator('#tab-sync').click();
  await fallback.locator('#clip-file').setInputFiles({ name: 'long.mp4', mimeType: 'video/mp4', buffer: clip });
  await fallback.locator('#clip-limit').filter({ hasText: /10 minutes/ }).waitFor();
  await fallback.locator('#align-clip').click();
  await fallback.locator('#tab-export').click();
  assert.match(await fallback.locator('#export-note').textContent(), /10 minutes/);
  assert.equal(await fallback.locator('#generate').isDisabled(), true);
  await fallback.locator('#export-trim').click();
  assert.ok(await fallback.locator('#trim-limit').isVisible());
  await fallback.locator('#fit-limit').click();
  assert.equal(await fallback.locator('#trim-end').inputValue(), '600000');
  assert.equal(await fallback.locator('#generate').isDisabled(), false);
  await fallback.locator('#all-time').click();
  assert.equal(await fallback.locator('#generate').isDisabled(), true);
  await fallback.locator('#tab-export').click();
  await fallback.locator('#export-kind label').last().click();
  assert.equal(await fallback.locator('#generate').isDisabled(), false);
});

test('a bad replacement keeps the sync, trim, appearance and ready download', async t => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  t.after(() => page.close());
  await page.goto(home + 'fr/studio/');
  await page.locator('#try-demo').click();
  await page.locator('#board-style').selectOption('carbon');
  await page.locator('#tab-export').click();
  await page.selectOption('#overlay-format', 'mp4');
  await page.locator('#generate').click();
  const event = page.waitForEvent('download');
  await page.locator('#download').click();
  const clip = await readFile(await (await event).path());
  await page.locator('#tab-sync').click();
  await page.locator('#clip-file').setInputFiles({ name: 'match.mp4', mimeType: 'video/mp4', buffer: clip });
  await page.locator('#next-point').click();
  await page.locator('#align-clip').click();
  assert.equal(await page.locator('#match-clock').textContent(), '0:08');
  assert.equal(await page.locator('#video-clock').textContent(), '0:00');
  await page.locator('#tab-trim').click();
  await page.locator('#next-point').click();
  await page.locator('#end-here').click();
  await page.locator('#tab-export').click();
  await page.locator('#generate').click();
  await page.locator('#download').waitFor();
  const ready = await page.locator('#download').getAttribute('href');
  await page.locator('#tab-sync').click();
  await page.locator('#clip-file').setInputFiles({ name: 'broken.mp4', mimeType: 'video/mp4', buffer: Buffer.from('bad') });
  await page.locator('#clip-status.error').waitFor();
  assert.equal(await page.locator('#download').getAttribute('href'), ready);
  await page.locator('#tab-export').click();
  await page.locator('#replace-file').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await page.locator('#file-status').filter({ hasText: /illisible/ }).waitFor();
  assert.equal(await page.locator('#download').getAttribute('href'), ready);
  assert.equal(await page.locator('#trim-end').inputValue(), '17000');
  assert.equal(await page.locator('#clip-name').textContent(), 'match.mp4');
  await page.reload();
  await page.locator('#score-file').setInputFiles(fixture);
  await page.locator('#score-board').waitFor();
  assert.equal(await page.locator('#panel-color').inputValue(), '#15181d');
  assert.equal(await page.locator('.player-name').first().inputValue(), '');
});

test('the loaded editor works offline when the browser blocks saved preferences', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } });
  });
  await page.goto(home + 'fr/studio/');
  await page.locator('#try-demo').waitFor();
  await page.context().setOffline(true);
  await page.locator('#score-file').setInputFiles(fixture);
  await page.locator('.player-name').first().fill('Camille');
  await page.locator('#board-style').selectOption('pwt');
  await page.locator('#tab-export').click();
  await page.locator('#generate').click();
  await page.locator('#download').waitFor();
  assert.match(await page.locator('#download').getAttribute('href'), /^blob:/);
  const [panel, points] = await framePixels(page, [[10, 50], [1022, 50]]);
  near(panel, [8, 56, 33]);
  near(points, [226, 239, 229]);
});

test('the start actions, magnifier and editor fit all six languages at phone width', async t => {
  const page = await browser.newPage({ viewport: { width: 360, height: 780 } });
  t.after(() => page.close());
  for (const language of languages) {
    await page.goto(home + language.toLowerCase() + '/studio/');
    const demo = page.locator('#try-demo');
    await demo.waitFor();
    const bounds = await demo.boundingBox();
    assert.ok(bounds.y + bounds.height <= 780, language);
    await page.locator('#welcome [data-zoom]').click();
    assert.ok(await page.locator('#magnifier').isVisible());
    assert.equal(await page.locator('form').count(), 0);
    await page.locator('#close-magnifier').click();
    assert.ok(await page.locator('#magnifier').isHidden());
    await demo.click();
    await page.locator('#workspace').waitFor();
    assert.ok(await page.locator('.player-flag').first().inputValue());
    for (const id of ['board', 'sync', 'trim', 'export']) {
      await page.locator('#tab-' + id).click();
      assert.ok(await page.locator('#panel-' + id).isVisible());
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), language + ' ' + id);
    }
  }
});

test('set and final inserts work offline, keep venue off screen and reset with the file', async t => {
  const page = await browser.newPage({ viewport: { width: 390, height: 840 } });
  t.after(() => page.close());
  await page.goto(home + 'fr/studio/');
  await page.context().setOffline(true);
  await page.locator('#score-file').setInputFiles({
    name: 'two-sets.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(completedMatch())),
  });
  const levels = page.locator('.player-level');
  await levels.first().waitFor();
  assert.deepEqual(await levels.allTextContents(), ['Niveau 0', 'Niveau 3,25', 'Niveau —', 'Niveau 5,1']);
  await page.locator('#tab-recaps').click();
  assert.match(await page.locator('#score-summary').innerText(), /Pista · 2026-03-04 · 18:30 · Club <local>/);
  assert.deepEqual(await page.locator('#recap-select option').allTextContents(),
    ['Fin du set 1', 'Fin du set 2', 'Fin du match · Bilan individuel']);
  const canvas = page.locator('#recap-canvas');
  assert.match(await canvas.getAttribute('aria-label'), /Points gagnés · 24 · 0 · Balles de break converties · 3\/3 · 0\/0/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.locator('#recap-select').selectOption({ index: 2 });
  const chart = await canvas.getAttribute('aria-label');
  assert.match(chart, /Set 1  ·  6–0 · Set 2  ·  6–0/);
  assert.doesNotMatch(chart, /Club|Pista|Points gagnés|Niveau|3,25/);
  const event = page.waitForEvent('download');
  await page.locator('#recap-png').click();
  const png = await readFile(await (await event).path());
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [3840, 2160]);
  await page.locator('#recap-video').click();
  await page.locator('#recap-download').waitFor({ timeout: 30000 });
  const videoEvent = page.waitForEvent('download');
  await page.locator('#recap-download').click();
  const video = await videoEvent;
  assert.equal(video.suggestedFilename(), 'pwt-match.mp4');
  const input = new Input({ formats: [MP4], source: new BufferSource(await readFile(await video.path())) });
  try {
    const track = await input.getPrimaryVideoTrack();
    assert.equal(await track.getDisplayWidth(), 1920);
    assert.equal(await track.getDisplayHeight(), 1080);
    assert.equal(await input.computeDuration(), 8);
  } finally { input.dispose(); }
  await page.locator('#replace-file').setInputFiles(fixture);
  await page.locator('#tab-recaps').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('.player-level:visible').count(), 0);
  assert.doesNotMatch((await levels.allTextContents()).join(' '), /3,25|5,1/);
  assert.equal(await canvas.isVisible(), false);
  assert.doesNotMatch(await page.locator('#score-summary').innerText(), /Pista/);
});
