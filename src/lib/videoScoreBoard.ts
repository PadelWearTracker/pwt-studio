import brandLogo from '../assets/padelwear-tracker-logo.svg?raw';
import brandIcon from '../assets/padelwear-tracker-icon.svg?raw';
import { boardPalette, defaultBoardStyle, mix, type BoardStyle } from './boardColors';
import { flagColumns, flagHeight, flagWidth } from './flags';
import { nextServer, pointLabel, type Board, type ServiceOrder } from './videoScore';

export const panelWidth = 600;
export const panelHeight = (style: BoardStyle) => style.layout === 'player' ? 180 : 100;
const emblemWidth = 84, pointsWidth = 68, setWidth = 42;

// Both canonical paths are bundled so the first frame and offline exports have them.
function artwork(svg: string) {
  const image = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const path = new Path2D(image.querySelector('path')!.getAttribute('d')!);
  const { width, height } = image.querySelector('svg')!.viewBox.baseVal;
  function draw(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, ink: string) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size / height, size / height);
    ctx.fillStyle = ink;
    ctx.fill(path, 'evenodd');
    ctx.restore();
  }
  return { draw, ratio: width / height };
}

export const drawLogo = artwork(brandLogo).draw; // Recap cards keep the full wordmark.
const emblem = artwork(brandIcon);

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

export interface BoardLabels { tieBreak: string; star: string; golden: string }
export interface Roster {
  teams: { label: string; players: { name: string; flag: number; boardName?: string }[] }[];
  atlas: HTMLImageElement;
  orders: ServiceOrder[];
}

function flagAt(ctx: CanvasRenderingContext2D, atlas: HTMLImageElement, index: number, x: number, y: number, ink: string) {
  if (index < 0 || !atlas.complete || !atlas.naturalWidth) return;
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y - 9, 24, 18, 2); ctx.clip();
  ctx.drawImage(atlas, index % flagColumns * flagWidth, Math.floor(index / flagColumns) * flagHeight,
    flagWidth, flagHeight, x, y - 9, 24, 18);
  ctx.globalAlpha = 0.22; ctx.strokeStyle = ink; ctx.lineWidth = 2; ctx.stroke();
  ctx.restore();
}

function serviceMarker(ctx: CanvasRenderingContext2D, x: number, y: number, motion: boolean,
  { serverInk, ballInk, panel }: ReturnType<typeof boardPalette>) {
  ctx.save();
  ctx.translate(x, motion ? y - .5 : y);
  if (motion) {
    ctx.fillStyle = ballInk;
    for (const [dy, tail] of [[-4.6, -12.7], [0, -16.2], [4.6, -12.7]]) {
      ctx.beginPath(); ctx.moveTo(0, dy - 1.6);
      ctx.lineTo(tail, dy - .5); ctx.lineTo(tail, dy + .5);
      ctx.lineTo(0, dy + 1.6); ctx.fill();
    }
    // Leave a narrow gap between the trails and the ball.
    ctx.fillStyle = panel;
    ctx.beginPath(); ctx.arc(0, 0, 8.9, 0, 2 * Math.PI); ctx.fill();
  }
  ctx.fillStyle = motion ? ballInk : serverInk;
  ctx.beginPath(); ctx.arc(0, 0, motion ? 7.2 : 4.6, 0, 2 * Math.PI); ctx.fill();
  ctx.restore();
}

function drawTeams(ctx: CanvasRenderingContext2D, roster: Roster, state: Board, style: BoardStyle,
  colors: ReturnType<typeof boardPalette>, right: number, top: number, rowHeight: number) {
  const { ink, serverInk } = colors;
  const left = emblemWidth + 12, end = right - 12;
  const server = nextServer(state, roster.orders);
  const motion = style.marker !== 'dot';
  const flagGap = 31, markerGap = motion ? 33 : 20;
  const bracket = end - (motion ? 26 : 17);
  const split = style.layout === 'player';
  const showFlags = style.showFlags !== false;
  const alignFlags = split && showFlags && roster.teams.some(team => team.players.some(p => p.flag >= 0));
  const separator = ' / ';
  ctx.textAlign = 'left';
  ctx.font = split ? '700 25px Arial, sans-serif' : '700 24px Arial, sans-serif';
  const gap = ctx.measureText(separator).width;
  roster.teams.forEach(({ players }, row) => {
    const center = top + (row + .5) * rowHeight;
    const serving = server?.team === row;
    const pairOnly = serving && server.player === undefined;
    // Unnamed slots must remain distinct even when the localized placeholders are long.
    const names = players.map((p, i) => (p.boardName ?? (split ? p.name : (row ? 'B' : 'A') + (i + 1))).toUpperCase());
    const flags = players.map(p => showFlags ? p.flag : -1);
    // In a single row a shared country needs only one flag.
    if (!split && flags[0] === flags[1]) flags[1] = -1;
    const reserve = pairOnly ? end - bracket + 15 : serving ? markerGap : 0;
    const flagCount = split ? Number(alignFlags) : flags.filter(f => f >= 0).length;
    const space = end - left - reserve - (split ? 0 : gap) - flagCount * flagGap;
    let x = left;
    names.forEach((name, player) => {
      const current = serving && server.player === player;
      const y = split ? center + (player ? 1 : -1) * rowHeight / 4 : center;
      if (split) x = left;
      else if (player) {
        ctx.fillStyle = ink; ctx.fillText(separator, x, y);
        x += gap;
      }
      flagAt(ctx, roster.atlas, flags[player], x, y, ink);
      if (alignFlags || flags[player] >= 0) x += flagGap;
      // Let the longer name borrow unused room without squeezing out the other player.
      const limit = split ? space : space - Math.min(space / 2, ctx.measureText(names[1 - player]).width);
      const text = fitName(ctx, name, limit * 1.28);
      ctx.fillStyle = current ? serverInk : ink;
      ctx.fillText(text, x, y, limit);
      x += Math.min(limit, ctx.measureText(text).width);
      if (current) {
        serviceMarker(ctx, x + (motion ? 22.5 : 12), y, motion, colors);
        x += markerGap;
      }
    });
    if (pairOnly) {
      ctx.strokeStyle = ink; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(bracket - 4, center - 15); ctx.lineTo(bracket, center - 15);
      ctx.lineTo(bracket, center + 15); ctx.lineTo(bracket - 4, center + 15); ctx.stroke();
      serviceMarker(ctx, end - 3, center, motion, colors);
    }
  });
}

export function drawBoard(
  canvas: HTMLCanvasElement, state: Board, roster: Roster, labels: BoardLabels, style: BoardStyle = defaultBoardStyle,
) {
  const height = panelHeight(style);
  const pixels = Math.round(canvas.width * height / panelWidth);
  if (canvas.height !== pixels) canvas.height = pixels;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('canvas');
  ctx.setTransform(canvas.width / panelWidth, 0, 0, canvas.height / height, 0, 0);
  ctx.textBaseline = 'middle';
  const colors = boardPalette(style);
  const { panel, ink, sets, active, points, pointsInk } = colors;
  const live = state.points !== null;
  const special = state.tieBreak ? labels.tieBreak : state.pointKind === 'SP' ? labels.star :
    state.pointKind === 'GP' ? labels.golden : undefined;
  const top = live && special ? 26 : 0;
  const rowHeight = (height - top) / 2;
  const middle = top + rowHeight;
  const pointsLeft = live ? panelWidth - pointsWidth : panelWidth;
  const setsLeft = pointsLeft - state.sets.length * setWidth;

  ctx.fillStyle = panel;
  ctx.fillRect(0, 0, panelWidth, height);
  ctx.fillStyle = colors.emblem;
  ctx.fillRect(0, 0, emblemWidth, height);
  const iconHeight = 56;
  emblem.draw(ctx, (emblemWidth - iconHeight * emblem.ratio) / 2, (height - iconHeight) / 2, iconHeight, colors.emblemInk);
  ctx.fillStyle = colors.divider;
  ctx.fillRect(emblemWidth, middle - 1, setsLeft - emblemWidth, 2);
  if (colors.emblem === panel) ctx.fillRect(emblemWidth - 2, 20, 2, height - 40);
  if (top && special) {
    ctx.textAlign = 'left'; ctx.font = '700 19px Arial, sans-serif';
    ctx.fillStyle = ink;
    ctx.fillText(special, emblemWidth + 14, top / 2, setsLeft - emblemWidth - 28);
  }
  drawTeams(ctx, roster, state, style, colors, setsLeft, top, rowHeight);

  ctx.textAlign = 'center';
  state.sets.forEach((games, index) => {
    const current = live && index === state.sets.length - 1;
    const left = setsLeft + index * setWidth;
    const x = left + setWidth / 2;
    const bg = current ? active : sets;
    const fg = current ? colors.activeInk : colors.muted;
    ctx.fillStyle = bg;
    ctx.fillRect(left, 0, setWidth, height);
    ctx.fillStyle = mix(bg, fg, .23);
    ctx.fillRect(left + 4, middle - 1, setWidth - 8, 2);
    ctx.fillStyle = fg;
    if (top) {
      ctx.font = '700 18px Arial, sans-serif';
      ctx.fillText(`S${index + 1}`, x, top / 2);
    }
    ctx.font = current ? '700 32px Arial, sans-serif' : '500 29px Arial, sans-serif';
    games.forEach((value, row) => ctx.fillText(String(value), x, top + (row + .5) * rowHeight, setWidth - 8));
  });

  if (!live) return;
  const pointsX = pointsLeft + pointsWidth / 2;
  ctx.fillStyle = points;
  ctx.fillRect(pointsLeft, 0, pointsWidth, height);
  ctx.fillStyle = colors.pointsDivider;
  ctx.fillRect(pointsLeft, middle - 1, pointsWidth, 2);
  ctx.fillStyle = pointsInk;
  if (top) {
    ctx.font = '700 18px Arial, sans-serif';
    ctx.fillText(state.tieBreak ? 'TB' : state.pointKind!, pointsX, top / 2);
  }
  roster.teams.forEach((_, row) => {
    const value = pointLabel(state, row);
    const size = value.startsWith('AD') ? 24 : Math.min(rowHeight - 8, 38);
    ctx.font = '700 ' + size + 'px Arial, sans-serif';
    ctx.fillText(value, pointsX, top + (row + .5) * rowHeight, pointsWidth - 14);
  });
}
