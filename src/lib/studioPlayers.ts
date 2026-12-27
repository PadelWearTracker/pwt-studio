import { flagCodes, flagColumns } from './flags';
import { overlayName, type NameFormat } from './playerNames';
import type { Roster } from './videoScoreBoard';
import { actors, type ServiceOrder, type VideoScore } from './videoScore';

// Countries where padel is played most, offered after the flags already chosen and the visitor's own country.
const padelCountries = ['ES', 'AR', 'IT', 'FR', 'PT', 'BR', 'BE', 'NL', 'SE', 'GB'];
const suggestionCount = 10;
// Only the watch wearer is remembered: the same person exports every match recorded on their watch.
const recorderKey = 'pwt-studio.recorder';

function regionOf(tag: string) {
  try { return new Intl.Locale(tag).maximize().region; } catch { return undefined; }
}

function loadRecorder(): { name: string; flag: string } {
  try {
    const saved = JSON.parse(localStorage.getItem(recorderKey) ?? 'null');
    return { name: typeof saved?.name === 'string' ? saved.name : '', flag: flagCodes.includes(saved?.flag) ? saved.flag : '' };
  } catch {
    return { name: '', flag: '' };
  }
}

function saveRecorder(name: string, flag: string) {
  try {
    if (name || flag) localStorage.setItem(recorderKey, JSON.stringify({ name, flag }));
    else localStorage.removeItem(recorderKey);
  } catch { /* Private windows can refuse storage; the names still work for this visit. */ }
}

export const examplePlayers = [
  ['Inès Martin-Lefèvre', 'FR'], ['Lucía Fernández Ruiz', 'ES'],
  ['Tiago Monteiro Silva', 'PT'], ['Alba Rossi', 'IT'],
];

export function setupPlayers(root: HTMLElement, language: string, changed: () => void) {
  const atlas = root.querySelector<HTMLImageElement>('#flag-atlas')!;
  const fields = [...root.querySelectorAll<HTMLFieldSetElement>('.team')];
  const names = [...root.querySelectorAll<HTMLInputElement>('.player-name')];
  const flags = [...root.querySelectorAll<HTMLSelectElement>('.player-flag')];
  const levels = [...root.querySelectorAll<HTMLElement>('.player-level')];
  const number = new Intl.NumberFormat(language, { maximumSignificantDigits: 17 });
  const formats = [...root.querySelectorAll<HTMLInputElement>('input[name="name-format"]')];
  const displayName = (name: string) => overlayName(name, formats.find(option => option.checked)!.value as NameFormat);
  const setFields = [...root.querySelectorAll<HTMLFieldSetElement>('.service-set')];
  const orders = setFields.map(set => [...set.querySelectorAll('select')]);
  const regions = new Intl.DisplayNames([language], { type: 'region' });
  const ownNames: Record<string, string> = JSON.parse(atlas.dataset.names ?? '{}');
  const label = (code: string) => ownNames[code] ?? regions.of(code) ?? code;
  const homeRegions = [regionOf(navigator.language), regionOf(language)];

  const all = document.createElement('optgroup');
  all.label = atlas.dataset.all ?? '';
  flagCodes.map(code => ({ code, label: label(code) }))
    .sort((a, b) => a.label.localeCompare(b.label, language))
    .forEach(({ code, label }) => all.append(new Option(label, code)));
  const suggested = flags.map(select => {
    const group = document.createElement('optgroup');
    group.label = atlas.dataset.suggested ?? '';
    select.append(group, all.cloneNode(true));
    return group;
  });

  // Flags chosen for other players come first, so teammates from the same country are one tap away.
  function suggest() {
    const codes = [...new Set([...flags.map(select => select.value), ...homeRegions, ...padelCountries])]
      .filter((code): code is string => !!code && flagCodes.includes(code)).slice(0, suggestionCount);
    flags.forEach((select, i) => {
      const value = select.value;
      suggested[i].replaceChildren(...codes.map(code => new Option(label(code), code)));
      select.value = value;
    });
  }

  function read(): Roster {
    const teams = fields.map((field, team) => ({
      label: field.dataset.teamLabel!,
      players: [0, 1].map(slot => {
        const i = team * 2 + slot;
        const name = names[i].value.trim();
        return { name: name || names[i].placeholder, boardName: name ? displayName(name) : undefined, flag: flagCodes.indexOf(flags[i].value) };
      }),
    }));
    const service: ServiceOrder[] = [];
    orders.forEach(([team, a, b], i) => {
      [a, b].forEach((select, row) => {
        teams[row].players.forEach((player, slot) => { select.options[slot + 1].textContent = player.name; });
      });
      if (setFields[i].hidden || (team.value !== 'A' && team.value !== 'B')) return;
      const first = (select: HTMLSelectElement) => select.value === '1' ? 1 : select.value === '2' ? 2 : undefined;
      service.push({ set: i + 1, firstTeam: team.value, firstA: first(a), firstB: first(b) });
    });
    return { teams, orders: service, atlas };
  }

  function showFlag(select: HTMLSelectElement) {
    const i = flagCodes.indexOf(select.value);
    const rows = Math.ceil(flagCodes.length / flagColumns);
    select.parentElement!.classList.toggle('has-flag', i >= 0);
    const icon = select.previousElementSibling as HTMLElement;
    icon.style.backgroundImage = i >= 0 ? 'url("' + atlas.src + '")' : '';
    icon.style.backgroundSize = `${flagColumns * 100}% ${rows * 100}%`;
    icon.style.backgroundPosition = (i % flagColumns / (flagColumns - 1) * 100) + '% ' + (Math.floor(i / flagColumns) / (rows - 1) * 100) + '%';
  }
  suggest();
  let roster = read();
  function update() { roster = read(); changed(); }
  let demo = false;
  const remember = () => {
    if (!demo) saveRecorder(names[0].value.trim(), flags[0].value);
  };
  names.forEach((field, i) => field.addEventListener('input', () => { if (i === 0) remember(); update(); }));
  flags.forEach((select, i) => select.addEventListener('change', () => {
    if (i === 0) remember();
    showFlag(select); suggest(); update();
  }));
  orders.flat().forEach(select => select.addEventListener('change', update));
  formats.forEach(option => option.addEventListener('change', update));

  return {
    atlas, controls: [...names, ...flags, ...orders.flat(), ...formats],
    get roster() { return roster; },
    reset(match: VideoScore, isDemo: boolean) {
      demo = isDemo;
      const recorder = loadRecorder();
      // Imported levels belong to the match slots, never to the saved name or the video.
      const ratings = match.matchInfo?.playerLevels;
      levels.forEach((row, i) => {
        const value = ratings?.[actors[i]];
        row.hidden = !ratings || !Object.keys(ratings).length;
        row.querySelector('span')!.textContent = value === undefined ? '—' : number.format(value);
      });
      names.forEach((input, i) => { input.value = demo ? examplePlayers[i][0] : i === 0 ? recorder.name : ''; });
      flags.forEach((select, i) => { select.value = demo ? examplePlayers[i][1] : i === 0 ? recorder.flag : ''; });
      flags.forEach(showFlag);
      suggest();
      const count = (match.points.at(-1)?.scoreAfter ?? match.initial).sets.length;
      orders.forEach(([team, a, b], i) => {
        setFields[i].hidden = i >= count;
        const order = match.serviceOrders.find(o => o.set === i + 1);
        team.value = order?.firstTeam ?? '';
        a.value = String(order?.firstA ?? '');
        b.value = String(order?.firstB ?? '');
      });
      roster = read();
    },
  };
}
