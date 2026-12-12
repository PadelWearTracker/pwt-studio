import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { preview } from 'astro';
import { BufferSource, Input, MP4 } from 'mediabunny';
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

/** Colors at the given positions, one second into the video offered for download. */
const framePixels = (page, positions) => page.locator('#download').evaluate(async (link, positions) => {
  const video = document.createElement('video');
  video.muted = true;
  video.src = link.href;
  // Seeking guarantees a painted frame; right after loading, the canvas can still receive black.
  await new Promise((resolve, reject) => { video.onloadeddata = resolve; video.onerror = reject; });
  await new Promise(resolve => { video.onseeked = resolve; video.currentTime = 1; });
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(video, 0, 0);
  return positions.map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data.slice(0, 3)]);
}, positions);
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
      window.drawnNames.push([this.canvas.width, text]);
      return draw.call(this, text, ...args);
    };
  });
  await page.goto(home + 'fr/studio/');
  const format = value => page.locator(`input[name="name-format"][value="${value}"]`);
  const drew = (width, name) => page.waitForFunction(([w, n]) => window.drawnNames.some(([pw, pn]) => pw === w && pn === n), [width, name]);
  await drew(600, 'L. Fernández Ruiz');
  const example = page.locator('#score-example');
  const choices = page.locator('#name-format');
  assert.equal(await example.isVisible(), true);
  assert.equal(await choices.isVisible(), false);
  await page.locator('#try-demo').click();
  await choices.waitFor();
  assert.equal(await example.isVisible(), false);
  assert.equal(await format('given').isChecked(), true);
  const player = page.locator('.player-name').first();
  await player.fill('Émilie de Souza');
  await format('family').check();
  await drew(600, 'Émilie D.');
  await page.locator('#generate').click();
  await page.locator('#download').waitFor();
  await drew(1200, 'Émilie D.');
  await format('full').check();
  await drew(600, 'Émilie de Souza');
  assert.equal(await page.locator('#download').isVisible(), false);
  assert.equal(await player.inputValue(), 'Émilie de Souza');
  await page.locator('#score-file').setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await page.locator('#file-status').filter({ hasText: /\S/ }).waitFor();
  assert.equal(await example.isVisible(), true);
  assert.equal(await choices.isVisible(), false);
  await page.locator('#score-file').setInputFiles(fixture);
  await format('given').check();
  await drew(600, 'É. de Souza');
  assert.equal(await player.inputValue(), 'Émilie de Souza');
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
    panel: [...canvas.getContext('2d').getImageData(5, 65, 1, 1).data],
    points: [...canvas.getContext('2d').getImageData(595, 65, 1, 1).data],
  }));
  assert.deepEqual(firstFrame, { width: 600, height: 180, panel: [8, 56, 33, 255], points: [226, 239, 229, 255] });
  const pixels = () => board.evaluate(canvas => canvas.toDataURL());
  const initial = await pixels();
  await page.locator('#next-point').click();
  assert.match(await page.locator('#score-description').textContent(), /Team A.*points · 15/i);
  assert.notEqual(await pixels(), initial);

  await page.locator('#trim-start').evaluate(input => {
    input.value = '5000';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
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
    assert.equal(await video.getDisplayWidth(), 1200);
    assert.equal(await video.getDisplayHeight(), 360);
    assert.equal(await input.computeDuration(), 25);
  } finally { input.dispose(); }
});

test('scoreboard frames cover each rally exactly, even when a long rally precedes shorter ones', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(home + 'fr/studio/');
  const match = JSON.parse(await readFile(fixture, 'utf8'));
  match.durationMs = 5_478_000;
  const times = [69_000, 98_000, 140_000];
  match.points.forEach((point, i) => { point.atMs = times[i]; });
  await page.locator('#score-file').setInputFiles({
    name: 'rallies.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(match)),
  });
  await page.locator('#generate').click();
  const saved = page.waitForEvent('download');
  await page.locator('#download').click();
  const bytes = await readFile(await (await saved).path());
  const input = new Input({ formats: [MP4], source: new BufferSource(bytes) });
  try {
    const video = await input.getPrimaryVideoTrack();
    const scale = await video.getTimeResolution();
    assert.equal(await input.computeDuration(), 5478);
    // Some readers reconstruct durations from presentation times, masking a broken MP4
    // decode timeline. Check the actual time-to-sample table of this single-track overlay.
    const stts = bytes.indexOf('stts');
    assert.ok(stts > 0);
    const runs = Array.from({ length: bytes.readUInt32BE(stts + 8) }, (_, i) => [
      bytes.readUInt32BE(stts + 12 + 8 * i), bytes.readUInt32BE(stts + 16 + 8 * i) / scale,
    ]);
    assert.deepEqual(runs, [[1, 69], [1, 29], [1, 42], [1, 5338]]);
  } finally { input.dispose(); }
});

test('chosen colors reach the preview and the exported scoreboard, and can be reset', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(home + 'en/studio/');
  await page.locator('#score-file').setInputFiles(fixture);
  const board = page.locator('#score-board');
  await board.waitFor({ state: 'visible' });
  const colors = () => board.evaluate(canvas => [5, 595].map(x => [...canvas.getContext('2d').getImageData(x, 65, 1, 1).data.slice(0, 3)]));
  const standard = await colors();
  await page.locator('#panel-color').fill('#ffffff');
  await page.locator('#points-color').fill('#202080');
  assert.deepEqual(await colors(), [[255, 255, 255], [32, 32, 128]]);

  await page.locator('#generate').click();
  await page.locator('#download').waitFor({ state: 'visible' });
  const exported = await framePixels(page, [[10, 130], [1190, 130]]);
  near(exported[0], [255, 255, 255]);
  near(exported[1], [32, 32, 128]);

  await page.locator('#reset-colors').click();
  assert.deepEqual(await colors(), standard);
  assert.equal(await page.locator('#download').isVisible(), false, 'a video in the old colors is no longer offered');
});

test('marks set at the current point select the part to export, and a mark past the other starts again', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(home + 'en/studio/');
  await page.locator('#score-file').setInputFiles(fixture);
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

test('a synced clip becomes a finished vertical video with the score drawn on it', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(home + 'en/studio/');
  await page.locator('#score-file').setInputFiles(fixture);
  assert.equal(await page.locator('#export-kind').isVisible(), false);

  // Studio's own export is a valid landscape clip: 30 seconds, no sound.
  await page.locator('#generate').click();
  const clipEvent = page.waitForEvent('download');
  await page.locator('#download').click();
  const clip = await (await clipEvent).path();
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
  await page.locator('#generate').click();
  await page.locator('#download').waitFor({ state: 'visible' });
  const [outside, inside, rightOfBoard] = await framePixels(page, [[6, 120], [18, 120], [496, 120]]);
  near(outside, [0, 0, 0]);
  near(inside, [8, 56, 33]);
  near(rightOfBoard, [0, 0, 0]);

  await page.locator('input[value="vertical"]').check();
  assert.equal(await page.locator('#edge-distance').isVisible(), false);
  assert.equal(await page.locator('#framing').isVisible(), true);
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

  await page.locator('input[value="scoreboard"]').check();
  await page.locator('#generate').click();
  const overlayEvent = page.waitForEvent('download');
  await page.locator('#download').click();
  assert.equal((await overlayEvent).suggestedFilename(), 'scoreboard-overlay.mp4');
});

test('a browser without an encoder can preview the score and explains why export is unavailable', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addInitScript(() => { delete window.VideoEncoder; });
  await page.goto(home + 'en/studio/');
  await page.locator('#score-file').setInputFiles(fixture);
  await page.locator('#score-board').waitFor({ state: 'visible' });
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
  await page.locator('#generate').click();
  await page.locator('#download').waitFor({ state:'visible' });
  const [ball, flag] = await framePixels(page, [[866,176],[46,175]]);
  near(ball,[222,245,127]);
  near(flag,[255,255,255]);

  await page.locator('#score-file').setInputFiles(fixture);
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
  const flag = page.locator('.player-flag');
  const suggested = (i) => flag.nth(i).locator('optgroup').first().locator('option').evaluateAll(options => options.map(o => o.value));
  assert.equal((await suggested(1))[0], 'FR');
  assert.equal(await flag.nth(1).locator('option[value="GB-SCT"]').last().textContent(), 'Écosse');
  assert.equal(await flag.nth(1).locator('option[value="PC"], option[value="AQ"]').count(), 0);

  // The country name starts after the round flag, whatever the browser does with native lists.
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
  assert.equal(await page.locator('.player-name').nth(0).inputValue(), 'Inès Martin');
  assert.equal(await flag.nth(0).inputValue(), 'JP');
  assert.equal(await page.locator('.player-name').nth(1).inputValue(), '');
  assert.match(await page.locator('#score-description').textContent(), /Inès Martin/);
});
