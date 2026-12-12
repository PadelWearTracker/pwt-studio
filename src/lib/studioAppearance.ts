import { nameFormats, type NameFormat } from './playerNames';
import type { BoardStyle } from './boardColors';

const storageKey = 'pwt-studio.appearance';

export function setupAppearance(root: HTMLElement) {
  const panel = root.querySelector<HTMLInputElement>('#panel-color')!;
  const points = root.querySelector<HTMLInputElement>('#points-color')!;
  const presets = [...root.querySelectorAll<HTMLButtonElement>('.presets button')];
  const styles = [...root.querySelectorAll<HTMLInputElement>('input[name="name-format"]')];
  const reset = root.querySelector<HTMLButtonElement>('#reset-colors')!;
  const read = (): BoardStyle => ({ panel: panel.value, points: points.value });

  function showPreset() {
    for (const button of presets) {
      button.setAttribute('aria-pressed', String(panel.value === button.dataset.panel && points.value === button.dataset.points));
    }
  }
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (saved && /^#[a-f0-9]{6}$/i.test(saved.panel) && /^#[a-f0-9]{6}$/i.test(saved.points)) {
      panel.value = saved.panel;
      points.value = saved.points;
      if (nameFormats.includes(saved.format as NameFormat)) {
        for (const radio of styles) radio.checked = radio.value === saved.format;
      }
    }
  } catch { /* Private browsing can block local storage. */ }
  showPreset();

  function remember() {
    showPreset();
    try {
      localStorage.setItem(storageKey, JSON.stringify({ ...read(), format: styles.find(r => r.checked)?.value }));
    } catch { /* Keep editing without persistence. */ }
  }

  for (const field of [panel, points, ...styles]) field.addEventListener('change', remember);

  return {
    read,
    controls: [panel, points, reset, ...presets],
    listen(changed: () => void) {
      for (const field of [panel, points]) field.addEventListener('input', () => { showPreset(); changed(); });
      for (const button of [reset, ...presets]) {
        button.addEventListener('click', () => {
          panel.value = button.dataset.panel ?? panel.defaultValue;
          points.value = button.dataset.points ?? points.defaultValue;
          remember();
          changed();
        });
      }
    },
  };
}
