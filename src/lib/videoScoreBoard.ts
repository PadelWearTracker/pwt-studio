import brandLogo from '../assets/padelwear-tracker-logo.svg?raw';
import brandIcon from '../assets/padelwear-tracker-icon.svg?raw';
import { boardPalette, defaultBoardStyle, mix, type BoardStyle } from './boardColors';
import { flagColumns, flagHeight, flagWidth } from './flags';
import { panelWidth } from './videoFormats';
import { nextServer, pointLabel, scoreMoment, type Board, type ServiceOrder } from './videoScore';

export const panelHeight = (style: BoardStyle) => style.layout === 'player' ? 180 : 100;
export const tabHeight = 34;
const pointsWidth = 68, setWidth = 42;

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

// International on-air terms. The editor and accessible description use local translations.
const captions = {
  star: 'STAR POINT', golden: 'GOLDEN POINT', breakPoint: 'BREAK POINT',
  setPoint: 'SET POINT', matchPoint: 'MATCH POINT',
};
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

function drawTeams(ctx: CanvasRenderingContext2D, roster: Roster, server: ReturnType<typeof nextServer>, style: BoardStyle,
  colors: ReturnType<typeof boardPalette>, right: number, rowHeight: number) {
  const { ink, serverInk } = colors;
  const left = 12, end = right - 12;
  const logoHeight = 28, logoX = end - logoHeight * emblem.ratio;
  const bracket = end - 30;
  const flagGap = 31;
  const split = style.layout === 'player';
  const showFlags = style.showFlags !== false;
  const alignFlags = split && showFlags && roster.teams.some(team => team.players.some(p => p.flag >= 0));
  const separator = ' / ';
  ctx.textAlign = 'left';
  ctx.font = split ? '700 25px Arial, sans-serif' : '700 24px Arial, sans-serif';
  const gap = ctx.measureText(separator).width;
  roster.teams.forEach(({ players }, row) => {
    const center = (row + .5) * rowHeight;
    const serving = server?.team === row;
    const pairOnly = serving && server.player === undefined;
    // Unnamed slots must remain distinct even when the localized placeholders are long.
    const names = players.map((p, i) => (p.boardName ?? (split ? p.name : (row ? 'B' : 'A') + (i + 1))).toUpperCase());
    const flags = players.map(p => showFlags ? p.flag : -1);
    // In a single row a shared country needs only one flag.
    if (!split && flags[0] === flags[1]) flags[1] = -1;
    const nameEnd = pairOnly ? bracket - 15 : serving ? logoX - 10 : end;
    const flagCount = split ? Number(alignFlags) : flags.filter(f => f >= 0).length;
    const space = nameEnd - left - (split ? 0 : gap) - flagCount * flagGap;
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
      if (current) emblem.draw(ctx, logoX, y - logoHeight / 2, logoHeight, colors.logoInk);
    });
    if (pairOnly) {
      ctx.strokeStyle = ink; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(bracket - 4, center - 15); ctx.lineTo(bracket, center - 15);
      ctx.lineTo(bracket, center + 15); ctx.lineTo(bracket - 4, center + 15); ctx.stroke();
      emblem.draw(ctx, logoX, center - logoHeight / 2, logoHeight, colors.logoInk);
    }
  });
}

export function drawBoard(
  canvas: HTMLCanvasElement, state: Board, roster: Roster, matchFormat: string | undefined,
  style: BoardStyle = defaultBoardStyle, mode: 'video' | 'webm' | 'mp4' = 'video',
) {
  const server = nextServer(state, roster.orders);
  const moment = scoreMoment(state, matchFormat, server?.team);
  // Both standalone formats need a fixed frame. WebM keeps space below the
  // board transparent between announcements. AVC fits the tab inside the panel.
  const opaque = mode === 'mp4';
  const tab = opaque ? 26 : tabHeight;
  const height = panelHeight(style) - (opaque && moment ? tab : 0);
  const total = height + (moment || mode === 'webm' ? tab : 0);
  const pixels = Math.round(canvas.width * total / panelWidth);
  if (canvas.height !== pixels) canvas.height = pixels;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  ctx.setTransform(canvas.width / panelWidth, 0, 0, canvas.height / total, 0, 0);
  ctx.textBaseline = 'middle';
  const colors = boardPalette(style);
  const { panel, sets, active, points, pointsInk } = colors;
  const live = state.points !== null;
  const rowHeight = height / 2;
  const pointsLeft = live ? panelWidth - pointsWidth : panelWidth;
  const setsLeft = pointsLeft - state.sets.length * setWidth;

  if (!opaque && total > height) ctx.clearRect(0, height, panelWidth, tab);
  ctx.fillStyle = panel;
  ctx.fillRect(0, 0, panelWidth, height);
  ctx.fillStyle = colors.divider;
  ctx.fillRect(0, rowHeight - 1, setsLeft, 2);
  drawTeams(ctx, roster, server, style, colors, setsLeft, rowHeight);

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
    ctx.fillRect(left + 4, rowHeight - 1, setWidth - 8, 2);
    ctx.fillStyle = fg;
    ctx.font = current ? '700 32px Arial, sans-serif' : '500 29px Arial, sans-serif';
    games.forEach((value, row) => ctx.fillText(String(value), x, (row + .5) * rowHeight, setWidth - 8));
  });

  if (!live) return;
  const pointsX = pointsLeft + pointsWidth / 2;
  ctx.fillStyle = points;
  ctx.fillRect(pointsLeft, 0, pointsWidth, height);
  ctx.fillStyle = colors.pointsDivider;
  ctx.fillRect(pointsLeft, rowHeight - 1, pointsWidth, 2);
  ctx.fillStyle = pointsInk;
  roster.teams.forEach((_, row) => {
    const value = pointLabel(state, row);
    const size = value.startsWith('AD') ? 24 : Math.min(rowHeight - 5, state.decidingPoint ? 32 : 38);
    ctx.font = '700 ' + size + 'px Arial, sans-serif';
    ctx.fillText(value, pointsX, (row + .5) * rowHeight, pointsWidth - 14);
  });

  if (moment) {
    const text = captions[moment];
    ctx.save();
    ctx.font = opaque ? '700 18px Arial, sans-serif' : '700 21px Arial, sans-serif';
    ctx.letterSpacing = '1px';
    const width = Math.ceil(ctx.measureText(text).width) + (opaque ? 36 : 48);
    if (opaque) {
      ctx.fillStyle = sets;
      ctx.fillRect(0, height, panelWidth, tab);
    }
    ctx.fillStyle = colors.tab;
    ctx.beginPath();
    ctx.roundRect(0, height, width, tab, opaque ? 0 : [0, 0, 5, 5]);
    ctx.fill();
    ctx.fillStyle = mix(colors.tab, colors.tabInk, .23);
    ctx.fillRect(0, height, width, 1);
    ctx.fillStyle = colors.tabInk;
    ctx.fillText(text, width / 2, height + tab / 2 + 1);
    ctx.restore();
  }
}
