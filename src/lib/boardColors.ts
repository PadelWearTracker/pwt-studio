/** Keep the same two editable colors in saved preferences, including for custom palettes. */
export interface BoardStyle {
  panel: string;
  points: string;
  layout?: 'team' | 'player';
  marker?: 'motion' | 'dot';
  showFlags?: boolean;
}

export const boardPresets = [
  { id: 'ivory', panel: '#f7f5ef', points: '#e6cc98', emblem: '#171717', sets: '#333333', active: '#171717' },
  { id: 'carbon', panel: '#15181d', points: '#f5f6f7', emblem: '#15181d', sets: '#2b2f36', active: '#2b2f36' },
  { id: 'pwt', panel: '#083821', points: '#e2efe5', emblem: '#052b1a', sets: '#052b1a', active: '#104b31' },
] as const;
export const defaultBoardStyle = boardPresets[0];

const light = '#ffffff', dark = '#171717';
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
  const preset = boardPresets.find(style => style.panel === panel && style.points === points);
  const { emblem, sets, active } = preset ?? { emblem: panel, sets: panel, active: panel };
  const ink = inkOn(panel);
  const setInk = inkOn(sets);
  const softInk = mix(setInk, sets, 0.3);
  const pointsInk = contrast(panel, points) >= readable ? panel : inkOn(points);
  const gold = ['#ffda79', '#805400'].find(color => contrast(color, panel) >= readable);
  return {
    id: preset?.id, panel, points, ink, pointsInk, serverInk: gold ?? ink,
    ballInk: gold === '#805400' ? '#a06d10' : gold ?? ink, emblem, emblemInk: inkOn(emblem),
    sets, active, activeInk: inkOn(active),
    muted: contrast(softInk, sets) >= readable ? softInk : setInk,
    divider: mix(panel, ink, 0.2),
    pointsDivider: mix(points, pointsInk, 0.25),
  };
}
