/** The two colors people choose. The scoreboard derives every other one, so that its text stays readable. */
export interface BoardStyle { panel: string; points: string }

/** The colors of the PadelWear Tracker logo. */
export const defaultBoardStyle: BoardStyle = { panel: '#083821', points: '#e2efe5' };

const light = '#f5faf7', dark = '#0b1f18';
const readable = 4.5;

const channels = (color: string) => [1, 3, 5].map(at => parseInt(color.slice(at, at + 2), 16));

/** Move from one #rrggbb color toward another, from 0 (the first) to 1 (the second). */
export function mix(from: string, to: string, share: number) {
  const target = channels(to);
  return '#' + channels(from).map((value, i) => Math.round(value + (target[i] - value) * share).toString(16).padStart(2, '0')).join('');
}

function luminance(color: string) {
  const [red, green, blue] = channels(color).map(value => {
    const share = value / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** WCAG contrast ratio, from 1 to 21. */
export function contrast(a: string, b: string) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

export const inkOn = (color: string) => contrast(light, color) >= contrast(dark, color) ? light : dark;

export function boardPalette({ panel, points }: BoardStyle) {
  const ink = inkOn(panel);
  const softInk = mix(ink, panel, 0.3);
  const pointsInk = contrast(panel, points) >= readable ? panel : inkOn(points);
  return {
    panel, points, ink, pointsInk,
    muted: contrast(softInk, panel) >= readable ? softInk : ink,
    header: mix(panel, ink === light ? '#000000' : '#ffffff', 0.2),
    divider: mix(panel, ink, 0.2),
    pointsDivider: mix(points, pointsInk, 0.25),
  };
}
