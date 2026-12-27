import brandLogo from '../assets/padelwear-tracker-logo.svg?raw';
import { boardPalette, defaultBoardStyle, type BoardStyle } from './boardColors';
import { flagColumns } from './flags';
import { nextServer, pointLabel, type Board, type ServiceOrder } from './videoScore';

export const panelWidth = 600, panelHeight = 180;
const headerHeight = 32, rowHeight = (panelHeight - headerHeight) / 2;
const pointsWidth = 96, setWidth = 52;
const nameInset = 12;
const headerFont = '700 18px Arial, sans-serif';

// Keep the canonical logo in the bundle so the first frame and offline exports have it.
// It is only ever scaled as a whole: the emblem and the lettering keep their proportions.
const logoHeight = 26;
const logoImage = new DOMParser().parseFromString(brandLogo, 'image/svg+xml');
const logo = new Path2D(logoImage.querySelector('path')!.getAttribute('d')!);
const logoScale = logoHeight / logoImage.querySelector('svg')!.viewBox.baseVal.height;

export function drawLogo(ctx: CanvasRenderingContext2D, x: number, y: number, height: number, ink: string) {
  const scale = logoScale * height / logoHeight;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.fillStyle = ink;
  ctx.fill(logo, 'evenodd');
  ctx.restore();
}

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

export interface BoardLabels { points: string; star: string; golden: string }
export interface Roster {
  teams: { label: string; players: { name: string; flag: number; boardName?: string }[] }[];
  atlas: HTMLImageElement;
  orders: ServiceOrder[];
}

function ball(ctx: CanvasRenderingContext2D, x: number, y: number, edge: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath(); ctx.arc(0, 0, 8, 0, 2 * Math.PI);
  ctx.fillStyle = '#def57f'; ctx.fill();
  ctx.strokeStyle = edge; ctx.lineWidth = 1; ctx.stroke();
  ctx.clip();
  ctx.beginPath(); ctx.arc(10, -5, 11, 0, 2 * Math.PI);
  ctx.strokeStyle = '#436130'; ctx.lineWidth = 2; ctx.stroke();
  ctx.restore();
}

export function drawBoard(
  canvas: HTMLCanvasElement, state: Board, roster: Roster, labels: BoardLabels, style: BoardStyle = defaultBoardStyle,
) {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('canvas');
  ctx.setTransform(canvas.width / panelWidth, 0, 0, canvas.height / panelHeight, 0, 0);
  const { panel, header, divider, ink, muted, points, pointsInk, pointsDivider } = boardPalette(style);
  // Once scoring is complete there is no point score; the sets fill the right edge instead.
  const showPoints = state.points !== null;
  const pointsLeft = showPoints ? panelWidth - pointsWidth : panelWidth;
  const setsLeft = pointsLeft - state.sets.length * setWidth;
  const headerY = headerHeight / 2;
  const firstRowY = headerHeight + rowHeight / 2;

  ctx.fillStyle = panel;
  ctx.fillRect(0, 0, panelWidth, panelHeight);
  ctx.fillStyle = header;
  ctx.fillRect(0, 0, pointsLeft, headerHeight);
  ctx.fillStyle = divider;
  ctx.fillRect(0, headerHeight + rowHeight, pointsLeft, 2);
  if (showPoints) {
    ctx.fillStyle = points;
    ctx.fillRect(pointsLeft, 0, pointsWidth, panelHeight);
    ctx.fillStyle = pointsDivider;
    ctx.fillRect(pointsLeft, headerHeight + rowHeight, pointsWidth, 2);
  }

  drawLogo(ctx, nameInset, headerY - logoHeight / 2, logoHeight, ink);

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = ink;
  const server = nextServer(state, roster.orders);
  const hasFlags = roster.teams.some(team => team.players.some(player => player.flag >= 0));
  const nameX = hasFlags ? nameInset + 32 : nameInset;
  const ballX = setsLeft - 16;
  roster.teams.forEach((team, row) => {
    const centerY = firstRowY + row * rowHeight;
    team.players.forEach(({ name, flag, boardName }, player) => {
      const y = centerY + (player === 0 ? -1 : 1) * rowHeight / 4;
      if (flag >= 0 && roster.atlas.complete && roster.atlas.naturalWidth) {
        ctx.save();
        ctx.beginPath(); ctx.arc(nameInset + 11, y, 11, 0, 2 * Math.PI); ctx.clip();
        ctx.drawImage(roster.atlas, flag % flagColumns * 64, Math.floor(flag / flagColumns) * 64, 64, 64, nameInset, y - 11, 22, 22);
        ctx.restore();
        // A faint ring keeps white-edged flags (Japan, Poland) round on a light scoreboard.
        ctx.save();
        ctx.globalAlpha = 0.3; ctx.strokeStyle = ink; ctx.lineWidth = 1.25;
        ctx.beginPath(); ctx.arc(nameInset + 11, y, 10.4, 0, 2 * Math.PI); ctx.stroke();
        ctx.restore();
      }
      ctx.font = '600 27px Arial, sans-serif';
      ctx.fillText(fitName(ctx, boardName ?? name, ballX - nameX - 15), nameX, y);
      if (server?.team === row && server.player === player) ball(ctx, ballX, y, ink);
    });
    if (server?.team === row && server.player === undefined) {
      ctx.strokeStyle = ink; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(ballX - 13, centerY - 19); ctx.lineTo(ballX - 10, centerY - 19);
      ctx.lineTo(ballX - 10, centerY + 19); ctx.lineTo(ballX - 13, centerY + 19); ctx.stroke();
      ball(ctx, ballX, centerY, ink);
    }
  });

  const special = state.pointKind === 'SP' ? labels.star : state.pointKind === 'GP' ? labels.golden : undefined;
  if (special) {
    ctx.fillStyle = ink; ctx.font = headerFont; ctx.textAlign = 'right';
    ctx.fillText(special, setsLeft - 12, headerY, Math.max(1, setsLeft - 156));
  }
  ctx.textAlign = 'center';
  state.sets.forEach((games, index) => {
    const active = state.points !== null && index === state.sets.length - 1;
    const x = setsLeft + (index + 0.5) * setWidth;
    ctx.fillStyle = active ? ink : muted;
    ctx.font = headerFont;
    ctx.fillText(`S${index + 1}`, x, headerY, setWidth - 4);
    ctx.font = active ? '700 34px Arial, sans-serif' : '400 34px Arial, sans-serif';
    games.forEach((value, row) => ctx.fillText(String(value), x, firstRowY + row * rowHeight, setWidth - 8));
  });

  if (!showPoints) return;
  const pointsX = pointsLeft + pointsWidth / 2;
  ctx.fillStyle = pointsInk;
  ctx.font = headerFont;
  ctx.fillText(state.tieBreak ? 'TB' : special ? state.pointKind! : labels.points, pointsX, headerY);
  roster.teams.forEach((_, row) => {
    const value = pointLabel(state, row);
    ctx.font = value.startsWith('AD') ? '700 34px Arial, sans-serif' : '700 46px Arial, sans-serif';
    ctx.fillText(value, pointsX, firstRowY + row * rowHeight, pointsWidth - 8);
  });
}
