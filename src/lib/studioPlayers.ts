import { flagCodes } from './flags';
import type { Roster } from './videoScoreBoard';
import type { ServiceOrder, VideoScore } from './videoScore';

export function setupPlayers(root: HTMLElement, language: string, changed: () => void) {
  const atlas = root.querySelector<HTMLImageElement>('#flag-atlas')!;
  const fields = [...root.querySelectorAll<HTMLFieldSetElement>('.team')];
  const names = [...root.querySelectorAll<HTMLInputElement>('.player-name')];
  const flags = [...root.querySelectorAll<HTMLSelectElement>('.player-flag')];
  const setFields = [...root.querySelectorAll<HTMLFieldSetElement>('.service-set')];
  const orders = setFields.map(set => [...set.querySelectorAll('select')]);
  const regions = new Intl.DisplayNames([language], { type: 'region' });
  const options = document.createDocumentFragment();
  flagCodes.map(code => ({ code, label: regions.of(code) ?? code }))
    .sort((a, b) => a.label.localeCompare(b.label, language))
    .forEach(({ code, label }) => options.append(new Option(label, code)));
  flags.forEach(select => select.append(options.cloneNode(true)));

  function read(): Roster {
    const teams = fields.map((field, team) => ({
      label: field.dataset.teamLabel!,
      players: [0, 1].map(slot => {
        const i = team * 2 + slot;
        return { name: names[i].value.trim() || names[i].placeholder, flag: flagCodes.indexOf(flags[i].value) };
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
    select.parentElement!.classList.toggle('has-flag', i >= 0);
    const icon = select.previousElementSibling as HTMLElement;
    icon.style.backgroundImage = i >= 0 ? 'url("' + atlas.src + '")' : '';
    icon.style.backgroundSize = '1600% 1600%';
    icon.style.backgroundPosition = (i % 16 / 15 * 100) + '% ' + (Math.floor(i / 16) / 15 * 100) + '%';
  }
  let roster = read();
  function update() { roster = read(); changed(); }
  names.forEach(field => field.addEventListener('input', update));
  flags.forEach(select => select.addEventListener('change', () => { showFlag(select); update(); }));
  orders.flat().forEach(select => select.addEventListener('change', update));

  return {
    atlas, controls: [...names, ...flags, ...orders.flat()],
    get roster() { return roster; },
    reset(match: VideoScore) {
      names.forEach(input => { input.value = ''; });
      flags.forEach(select => { select.value = ''; showFlag(select); });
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
