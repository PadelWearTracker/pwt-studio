import brandIcon from '../assets/padelwear-tracker-icon.svg?raw';
import { pointLabel, type Board } from './videoScore';

export const panelWidth = 600, panelHeight = 180;
const headerHeight = 44, rowHeight = (panelHeight - headerHeight) / 2;
const pointsWidth = 96, setWidth = 78;
const nameInset = 22;
const headerFont = '600 22px Arial, sans-serif';
const board = '#10392f', ink = '#f5faf7', muted = '#b6cfc3', mint = '#a7eccd';

// Keep the canonical mark in the bundle so the first frame and offline exports have it.
const icon = new DOMParser().parseFromString(brandIcon, 'image/svg+xml');
const mark = new Path2D(icon.querySelector('path')!.getAttribute('d')!);
const markScale = 30 / icon.querySelector('svg')!.viewBox.baseVal.height;

function fitName(ctx: CanvasRenderingContext2D, name: string, width: number) {
  if (ctx.measureText(name).width <= width) return name;
  const available = width - ctx.measureText('…').width;
  let prefix = '';
  for (const character of name) {
    if (ctx.measureText(prefix + character).width > available) break;
    prefix += character;
  }
  return prefix.trimEnd() + '…';
}

export interface BoardLabels { set: string; points: string }

export function drawBoard(canvas: HTMLCanvasElement, state: Board, names: string[], labels: BoardLabels) {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('canvas');
  ctx.setTransform(canvas.width / panelWidth, 0, 0, canvas.height / panelHeight, 0, 0);
  // Once scoring is complete there is no point score; the sets fill the right edge instead.
  const showPoints = state.points !== null;
  const pointsLeft = showPoints ? panelWidth - pointsWidth : panelWidth;
  const setsLeft = pointsLeft - state.sets.length * setWidth;
  const headerY = headerHeight / 2;
  const firstRowY = headerHeight + rowHeight / 2;

  ctx.fillStyle = board;
  ctx.fillRect(0, 0, panelWidth, panelHeight);
  ctx.fillStyle = '#0c2e26';
  ctx.fillRect(0, 0, pointsLeft, headerHeight);
  ctx.fillStyle = '#32584a';
  ctx.fillRect(0, headerHeight + rowHeight, pointsLeft, 2);
  if (showPoints) {
    ctx.fillStyle = mint;
    ctx.fillRect(pointsLeft, 0, pointsWidth, panelHeight);
    ctx.fillStyle = '#83c1a8';
    ctx.fillRect(pointsLeft, headerHeight + rowHeight, pointsWidth, 2);
  }

  ctx.save();
  ctx.translate(nameInset, headerY - 15);
  ctx.scale(markScale, markScale);
  ctx.fillStyle = '#e6f4ec';
  ctx.fill(mark, 'evenodd');
  ctx.restore();

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = headerFont;
  ctx.fillStyle = muted;
  ctx.fillText('PadelWear Tracker', nameInset + 32, headerY);
  ctx.fillStyle = ink;
  ctx.font = '600 34px Arial, sans-serif';
  names.forEach((name, row) => {
    ctx.fillText(fitName(ctx, name, setsLeft - nameInset - 8), nameInset, firstRowY + row * rowHeight);
  });

  ctx.textAlign = 'center';
  state.sets.forEach((games, index) => {
    const active = state.points !== null && index === state.sets.length - 1;
    const x = setsLeft + (index + 0.5) * setWidth;
    ctx.fillStyle = active ? ink : muted;
    ctx.font = headerFont;
    ctx.fillText(`${labels.set} ${index + 1}`, x, headerY, setWidth - 4);
    ctx.font = active ? '700 34px Arial, sans-serif' : '400 34px Arial, sans-serif';
    games.forEach((value, row) => ctx.fillText(String(value), x, firstRowY + row * rowHeight, setWidth - 8));
  });

  if (!showPoints) return;
  const pointsX = pointsLeft + pointsWidth / 2;
  ctx.fillStyle = board;
  ctx.font = headerFont;
  ctx.fillText(state.tieBreak ? 'TB' : state.decidingPoint ? `◆ ${labels.points}` : labels.points, pointsX, headerY);
  ctx.font = '700 46px Arial, sans-serif';
  names.forEach((_, row) => ctx.fillText(pointLabel(state, row), pointsX, firstRowY + row * rowHeight, pointsWidth - 8));
}
