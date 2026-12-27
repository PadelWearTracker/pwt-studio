import { nameFormats, type NameFormat } from './playerNames';
import { boardPalette, boardPresets, defaultBoardStyle, type BoardStyle } from './boardColors';

const storageKey = 'pwt-studio.appearance';

export function setupAppearance(root: HTMLElement) {
  const panel = root.querySelector<HTMLInputElement>('#panel-color')!;
  const points = root.querySelector<HTMLInputElement>('#points-color')!;
  const preset = root.querySelector<HTMLSelectElement>('#board-style')!;
  const sample = root.querySelector<HTMLElement>('#style-sample')!;
  const layouts = [...root.querySelectorAll<HTMLInputElement>('input[name="board-layout"]')];
  const markers = [...root.querySelectorAll<HTMLInputElement>('input[name="service-marker"]')];
  const flags = root.querySelector<HTMLInputElement>('#show-flags')!;
  const formats = [...root.querySelectorAll<HTMLInputElement>('input[name="name-format"]')];
  const reset = root.querySelector<HTMLButtonElement>('#reset-colors')!;
  const read = (): BoardStyle => ({
    panel: panel.value, points: points.value, showFlags: flags.checked,
    layout: layouts.find(r => r.checked)?.value === 'player' ? 'player' : 'team',
    marker: markers.find(r => r.checked)?.value === 'dot' ? 'dot' : 'motion',
  });

  function showPreset() {
    const colors = boardPalette(read());
    preset.value = colors.id ?? 'custom';
    sample.style.background = `linear-gradient(90deg, ${colors.emblem} 16%, ${colors.panel} 16% 60%, ${colors.active} 60% 78%, ${colors.points} 78%)`;
  }
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (saved && /^#[a-f0-9]{6}$/i.test(saved.panel) && /^#[a-f0-9]{6}$/i.test(saved.points)) {
      panel.value = saved.panel;
      points.value = saved.points;
      if (nameFormats.includes(saved.format as NameFormat)) {
        for (const radio of formats) radio.checked = radio.value === saved.format;
      }
      for (const radio of layouts) radio.checked = radio.value === (saved.layout === 'player' ? 'player' : 'team');
      for (const radio of markers) radio.checked = radio.value === (saved.marker === 'dot' ? 'dot' : 'motion');
      flags.checked = saved.showFlags !== false;
    }
  } catch { /* Private browsing can block local storage. */ }
  showPreset();

  function remember() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ ...read(), format: formats.find(r => r.checked)?.value }));
    } catch { /* Keep editing without persistence. */ }
  }

  for (const field of [panel, points, ...formats]) field.addEventListener('change', remember);

  return {
    read,
    controls: [panel, points, reset, preset, flags, ...layouts, ...markers],
    listen(changed: () => void) {
      for (const field of [panel, points]) field.addEventListener('input', () => { showPreset(); changed(); });
      for (const field of [flags, ...layouts, ...markers]) field.addEventListener('change', () => { remember(); changed(); });
      function apply(style: BoardStyle) {
        panel.value = style.panel;
        points.value = style.points;
        showPreset();
        remember();
        changed();
      }
      preset.addEventListener('change', () => apply(boardPresets.find(style => style.id === preset.value) ?? defaultBoardStyle));
      reset.addEventListener('click', () => apply(defaultBoardStyle));
    },
  };
}
