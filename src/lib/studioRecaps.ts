import { recaps, type Recap } from './recaps';
import { drawRecap, recapTitle } from './recapBoard';
import { renderRecapMp4 } from './videoScoreMp4';
import type { Roster } from './videoScoreBoard';
import type { VideoScore } from './videoScore';

export function setupRecaps(root: HTMLElement, roster: () => Roster) {
  const $ = <T extends HTMLElement>(id: string) => root.querySelector<T>('#' + id)!;
  const tab = $('tab-recaps');
  const select = $<HTMLSelectElement>('recap-select');
  const canvas = $<HTMLCanvasElement>('recap-canvas');
  const png = $<HTMLAnchorElement>('recap-png');
  const download = $<HTMLAnchorElement>('recap-download');
  const generate = $<HTMLButtonElement>('recap-video');
  const progress = $<HTMLProgressElement>('recap-progress');
  const status = $('recap-status');
  const buttonLabel = generate.textContent;
  const data = root.dataset;
  const labels = {
    set: data.set!, setEnd: data.setEnd!, final: data.matchEnd!, won: data.pointsWon!,
    breaks: data.breaksWon!, winners: data.winners!, errors: data.errors!,
  };
  let options: Recap[] = [];
  let work: AbortController | undefined;
  const current = () => options[select.selectedIndex];
  const file = (recap: Recap) => 'set' in recap ? 'pwt-set-' + recap.set : 'pwt-match';

  function reset() {
    work?.abort();
    work = undefined;
    if (download.href) URL.revokeObjectURL(download.href);
    download.removeAttribute('href');
    png.removeAttribute('href');
    download.hidden = progress.hidden = true;
    generate.hidden = false;
    generate.textContent = buttonLabel;
    status.textContent = '';
  }
  function show() {
    reset();
    const card = current();
    if (!card) return;
    canvas.setAttribute('aria-label', drawRecap(canvas, card, roster(), labels));
    png.href = '#';
    png.download = file(card) + '.png';
    if (!('VideoEncoder' in window)) {
      generate.hidden = true;
      status.textContent = data.unsupported!;
    }
  }
  select.addEventListener('change', show);
  png.addEventListener('click', () => {
    const still = document.createElement('canvas');
    still.width = 3840;
    still.height = 2160;
    drawRecap(still, current(), roster(), labels);
    png.href = still.toDataURL('image/png');
  });
  generate.addEventListener('click', async () => {
    if (work) { show(); return; }
    const job = work = new AbortController();
    const players = roster(), card = current();
    generate.textContent = data.cancel!;
    progress.value = 0;
    progress.hidden = false;
    status.textContent = data.working!;
    try {
      const blob = await renderRecapMp4((surface, seconds) => drawRecap(surface, card, players, labels, seconds),
        job.signal, value => { if (!job.signal.aborted) progress.value = value; });
      if (job.signal.aborted) return;
      download.href = URL.createObjectURL(blob);
      download.download = file(card) + '.mp4';
      generate.hidden = true;
      download.hidden = false;
      status.textContent = '';
      download.focus();
    } catch {
      if (!job.signal.aborted) status.textContent = data.failed!;
    } finally {
      if (work === job) {
        progress.hidden = true;
        generate.textContent = buttonLabel;
        work = undefined;
      }
    }
  });
  return {
    load(match: VideoScore) {
      reset();
      options = recaps(match, roster().orders);
      tab.hidden = !options.length;
      select.replaceChildren(...options.map(card => new Option(recapTitle(card, labels))));
      $('recap-unavailable').hidden = options.some(card => 'balances' in card);
    },
    stage(active: boolean) {
      canvas.hidden = !active;
      $('score-monitor').hidden = active;
      if (active) show();
      else reset();
    },
  };
}
