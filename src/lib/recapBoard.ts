import { drawLogo, type Roster } from './videoScoreBoard';
import { durationText } from './videoScore';
import type { Recap } from './recaps';

export interface RecapLabels {
  set: string; setEnd: string; final: string;
  won: string; breaks: string; winners: string; errors: string;
}

export function recapTitle(recap: Recap, labels: RecapLabels) {
  return 'set' in recap ? labels.setEnd.replace('#', String(recap.set)) : labels.final;
}

const white = '#f5fbf7', lime = '#d1fc74', mint = '#a4e8d6', dim = '#b5cfc5';
const colors = [lime, '#7fe5db', '#ffab88', '#bfb2ff'];
const rule = '#c5ffe127';
const signed = (n: number) => n > 0 ? '+' + n : String(n).replace('-', '−');
const ease = (n: number) => 1 - (1 - Math.min(1, Math.max(0, n))) ** 3;

// Same 16:9 composition for the monitor, still image and video frames.
export function drawRecap(canvas: HTMLCanvasElement, recap: Recap, roster: Roster, labels: RecapLabels, seconds = 8) {
  const c = canvas.getContext('2d')!;
  const scale = canvas.width / 1920;
  c.setTransform(scale, 0, 0, scale, 0, 0);
  c.lineCap = 'round';
  const names = roster.teams.flatMap(team => team.players.map(p => p.boardName ?? p.name));
  const description: string[] = [];
  function text(value: string | number, x: number, y: number, size: number, align: CanvasTextAlign = 'center',
                color = white, weight = 600, maxWidth = 1000, spacing = -.035) {
    c.font = weight + ' ' + size + 'px Inter, Arial, sans-serif';
    c.letterSpacing = size * spacing + 'px';
    c.textAlign = align;
    c.fillStyle = color;
    c.fillText(String(value), x, y + size * .34, maxWidth);
  }
  function line(x: number, y: number, end: number, bottom: number, color: string, width = 2) {
    c.beginPath(); c.moveTo(x, y); c.lineTo(end, bottom);
    c.strokeStyle = color; c.lineWidth = width; c.stroke();
  }
  const bg = c.createLinearGradient(0, 0, 1770, 990);
  bg.addColorStop(0, '#0a3f2a'); bg.addColorStop(.55, '#062f21'); bg.addColorStop(1, '#041f1b');
  c.fillStyle = bg; c.fillRect(0, 0, 1920, 1080);
  const glow = c.createRadialGradient(425, 52, 0, 425, 52, 1100);
  glow.addColorStop(0, '#18714a9c'); glow.addColorStop(1, '#10563800');
  c.fillStyle = glow; c.fillRect(0, 0, 1920, 1080);
  for (const [a,b,x,y] of [[-60,-40,385,306],[-205,81,485,-452],[-115,536,657,-59],[-120,454,598,-98],
    [-125,604,702,1244],[-34,765,558,1223],[-45,904,102,780]]) {
    line(a,b,x,y,'#befbb513',4); line(1920-a,b,1920-x,y,'#befbb513',4);
  }
  drawLogo(c, 93, 56, 78, white);
  line(80, 155, 1840, 155, '#d7fada45');
  const title = recapTitle(recap, labels);
  const duration = durationText(recap.duration);
  description.push(title, duration);
  text(title.toLocaleUpperCase(document.documentElement.lang), 960, 95, 34, 'center', lime, 700, 930, .12);
  text(duration, 1825, 94, 39, 'right', white, 600, 255, -.016);
  const clock = 1825 - Math.min(255, c.measureText(duration).width) - 40;
  c.beginPath(); c.arc(clock, 94, 17, 0, 2 * Math.PI);
  c.strokeStyle = white; c.lineWidth = 3; c.stroke();
  line(clock, 84, clock, 94, white, 3); line(clock, 94, clock + 7, 99, white, 3);

  if ('set' in recap) {
    description.push(names.slice(0, 2).join(' / '), recap.games.join('–'), names.slice(2).join(' / '));
    names.forEach((name, i) => text(name, i < 2 ? 102 : 1818, 277 + i % 2 * 74, 66,
      i < 2 ? 'left' : 'right', white, 600, 595, -.05));
    text(recap.games[0], 834, 314, 185, 'center', lime, 700);
    text(recap.games[1], 1086, 314, 185, 'center', white, 700);
    line(936, 314, 984, 314, '#aed3c4', 10);

    const counts = [recap.points, recap.breaks?.won, recap.winners, recap.errors];
    [labels.won, labels.breaks, labels.winners, labels.errors].forEach((label, i) => {
      const row = counts[i], y = 532 + 136 * i;
      const progress = ease(seconds - .08 * i);
      line(100, y - 68, 1820, y - 68, rule);
      text(label, 960, y, 43, 'center', white, 600, 620);
      description.push(label);
      for (const side of [0, 1]) {
        const chances = i === 1 ? recap.breaks?.chances[side] : undefined;
        const value = !row ? '—' : chances === undefined ? String(row[side]) : row[side] + '/' + chances;
        description.push(value);
        text(value, side ? 1820 : 100, y, 66, side ? 'right' : 'left', white, 600, 160);
        const length = side ? 323 : -323, x = side ? 1302 : 618;
        const total = row && (chances ?? row[0] + row[1]);
        line(x, y, x + length, y, '#b8e3c634', 13);
        if (row && total && row[side] && progress) {
          line(x, y, x + length * progress * row[side] / total, y, side ? mint : lime, 13);
        }
      }
    });
  } else {
    const title = labels.winners + ' − ' + labels.errors.toLocaleLowerCase(document.documentElement.lang);
    text(title, 96, 228, 48, 'left', white, 600, 1620);
    description.push(title);
    const { games, balances } = recap;
    const values = balances.flat();
    const step = Math.max(1, Math.ceil((Math.max(...values) - Math.min(...values)) / 7));
    const top = Math.max(1, Math.ceil(Math.max(...values) / step)) * step;
    const bottom = Math.min(-1, Math.floor(Math.min(...values) / step)) * step;
    const x = (n: number) => 165 + 1155 * n / games.length;
    const y = (n: number) => 322 + (top - n) * 594 / (top - bottom);
    for (let n = bottom; n <= top; n += step) {
      line(x(0), y(n), x(games.length), y(n), n ? rule : '#d9f9e994', n ? 2 : 3);
      text(signed(n), 127, y(n), 31, 'right', n ? dim : white, n ? 500 : 700);
    }
    games.forEach((score, i) => {
      c.setLineDash([6, 10]);
      line(x(i + 1), y(top) - 15, x(i + 1), y(bottom) + 15, '#e1fff950');
      c.setLineDash([]);
      const caption = labels.set + ' ' + (i + 1) + '  ·  ' + score.join('–');
      text(caption, x(i + 1), 993, 34);
      description.push(caption);
    });
    const final = balances.at(-1)!;
    const order = [0, 1, 2, 3].sort((a, b) => final[b] - final[a]);
    // Space tied or near-tied names without moving their measured endpoints.
    const rows: number[] = [];
    order.forEach((player, i) => rows.push(Math.max(y(final[player]), (rows[i - 1] ?? 212) + 98)));
    for (let i = 3; i >= 0; i--) rows[i] = Math.min(rows[i], (rows[i + 1] ?? 1014) - 98);
    const end = x(games.length);
    const progress = Math.min(1, seconds / 1.65);
    order.forEach((player, index) => {
      const color = colors[player], row = rows[index];
      const last = y(final[player]);
      c.save();
      c.beginPath(); c.rect(145, 275, (end - 145 + 20) * progress, 680); c.clip();
      c.beginPath(); c.moveTo(x(0), y(0));
      for (let i = 1; i < balances.length; i++) {
        const mid = (x(i - 1) + x(i)) / 2;
        c.bezierCurveTo(mid, y(balances[i - 1][player]), mid, y(balances[i][player]), x(i), y(balances[i][player]));
      }
      c.lineWidth = 13; c.strokeStyle = '#04231eac'; c.stroke();
      c.lineWidth = 8; c.strokeStyle = color; c.stroke();
      balances.forEach((values, i) => {
        c.beginPath(); c.arc(x(i), y(values[player]), i ? 11 : 7, 0, 2 * Math.PI);
        c.fillStyle = i ? color : white; c.fill();
        c.lineWidth = 3; c.strokeStyle = '#082c20'; c.stroke();
      });
      c.restore();
      c.save(); c.globalAlpha = ease((seconds - 1.5) * 2);
      line(end + 16, last, end + 37, last, color, 3);
      line(end + 37, last, 1420, row, color, 3);
      line(1420, row, 1445, row, color, 3);
      text(names[player], 1465, row, 42, 'left', color, 600, 232);
      text(signed(final[player]), 1825, row, 52, 'right', color, 700, 112);
      c.restore();
      description.push(names[player], ...balances.slice(1).map(point => signed(point[player])));
    });
  }
  return description.join(' · ');
}
