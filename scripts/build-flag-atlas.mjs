// Draws the rectangular flag-icons artwork listed in src/lib/flags.ts into src/assets/flags.webp.
// Run with `npm run flags`. Set CHROME_PATH when Google Chrome is not installed.
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { flagCodes, flagColumns, flagHeight, flagWidth } from '../src/lib/flags.ts';

const quality = 0.95;
const source = new URL('../node_modules/flag-icons/flags/4x3/', import.meta.url);
const target = new URL('../src/assets/flags.webp', import.meta.url);

const svgs = await Promise.all(flagCodes.map(code => readFile(new URL(code.toLowerCase() + '.svg', source), 'utf8')));
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
try {
  const page = await browser.newPage();
  const dataUrl = await page.evaluate(async ({ svgs, flagWidth, flagHeight, columns, quality }) => {
    const canvas = document.createElement('canvas');
    canvas.width = columns * flagWidth;
    canvas.height = Math.ceil(svgs.length / columns) * flagHeight;
    const ctx = canvas.getContext('2d');
    for (const [index, svg] of svgs.entries()) {
      const image = new Image();
      image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      await image.decode();
      ctx.drawImage(image, index % columns * flagWidth, Math.floor(index / columns) * flagHeight, flagWidth, flagHeight);
    }
    return canvas.toDataURL('image/webp', quality);
  }, { svgs, flagWidth, flagHeight, columns: flagColumns, quality });
  if (!dataUrl.startsWith('data:image/webp;base64,')) throw new Error('This browser cannot encode WebP.');
  await writeFile(target, Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'));
  console.log(`${flagCodes.length} flags written to src/assets/flags.webp`);
} finally {
  await browser.close();
}
