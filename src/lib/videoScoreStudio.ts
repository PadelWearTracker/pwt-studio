import { durationText, elapsed, parseVideoScore, pointLabel, recordedMs, scoreAt, setsText, type VideoScore } from './videoScore';
import { drawBoard, panelHeight, panelWidth } from './videoScoreBoard';
import { canEncodeScoreMp4, renderScoreMp4 } from './videoScoreMp4';

export function initStudio() {
  const root = document.querySelector<HTMLElement>('#score-studio')!;
  const labels = root.dataset;
  const $ = <T extends Element>(selector: string) => root.querySelector<T>(selector)!;
  const file = $<HTMLInputElement>('#score-file');
  const fileName = $<HTMLElement>('#file-name');
  const fileStatus = $<HTMLElement>('#file-status');
  const summary = $<HTMLElement>('#score-summary');
  const steps = [...root.querySelectorAll<HTMLElement>('[data-needs-file]')];
  const canvas = $<HTMLCanvasElement>('canvas');
  canvas.width = panelWidth;
  canvas.height = panelHeight;
  const names = [...root.querySelectorAll<HTMLInputElement>('.team-name')];
  const point = $<HTMLInputElement>('#score-point');
  const previous = $<HTMLButtonElement>('#previous-point');
  const next = $<HTMLButtonElement>('#next-point');
  const time = $<HTMLOutputElement>('#score-time');
  const description = $<HTMLOutputElement>('#score-description');
  const generate = $<HTMLButtonElement>('#generate');
  const download = $<HTMLAnchorElement>('#download');
  const status = $<HTMLElement>('#studio-status');
  const editHelp = $<HTMLElement>('#edit-help');
  const language = document.documentElement.lang;
  const boardLabels = { set: labels.set!.toLocaleUpperCase(language), points: labels.shortPoints! };
  const singlePoint = labels.point!.toLocaleLowerCase(language);
  let match: VideoScore | undefined;
  let revision = 0;
  const teamNames = () => names.map(n => n.value.trim() || n.placeholder);
  const setStatus = (element: HTMLElement, text: string, error = false) => {
    element.textContent = text;
    element.classList.toggle('error', error);
  };

  // Check once on load so an unsupported browser is told before any typing.
  const supported = canEncodeScoreMp4();
  supported.then(ok => {
    if (ok) return;
    generate.disabled = true;
    setStatus(fileStatus, labels.unsupported!, true);
  });

  function resetDownload() {
    if (download.href) URL.revokeObjectURL(download.href);
    download.removeAttribute('href');
    download.hidden = editHelp.hidden = true;
    generate.hidden = false;
    setStatus(status, '');
  }

  function preview() {
    if (!match) return;
    const index = Number(point.value);
    const { atMs, state, point: p } = scoreAt(match, index);
    const teams = teamNames();
    drawBoard(canvas, state, teams, boardLabels);
    previous.disabled = index <= 0;
    next.disabled = index >= match.points.length;
    time.value = (p ? `${labels.point} ${index} · ${labels.wonBy} ${teams[p.winner === 'A' ? 0 : 1]}` : labels.initial) +
      ' · ' + elapsed(atMs);
    point.setAttribute('aria-valuetext', time.value);
    const pointsHeading = state.tieBreak ? labels.tieBreak : state.decidingPoint ? labels.deciding : labels.points;
    description.value = teams.map((name, i) => [
      name, ...state.sets.map((set, index) => `${labels.set} ${index + 1} · ${set[i]}`),
      ...(state.points ? [`${pointsHeading} · ${pointLabel(state, i)}`] : []),
    ].join(', ')).join(' / ');
  }

  function showSummary(value: VideoScore) {
    const final = scoreAt(value, value.points.length).state;
    const length = recordedMs(value);
    summary.textContent = [
      setsText(final),
      length === null ? null : durationText(length),
      `${value.points.length} ${value.points.length === 1 ? singlePoint : labels.points}`,
    ].filter(Boolean).join(' · ');
    summary.hidden = false;
  }

  file.addEventListener('change', async () => {
    const current = ++revision;
    match = undefined;
    steps.forEach(step => step.hidden = true);
    summary.hidden = true;
    resetDownload();
    if (fileStatus.textContent !== labels.unsupported) setStatus(fileStatus, '');
    const input = file.files?.[0];
    fileName.textContent = input?.name ?? labels.noFile!;
    if (!input) return;
    try {
      if (input.size > 8 * 1024 * 1024) throw new Error('size');
      const parsed = parseVideoScore(await input.text());
      if (current !== revision) return;
      match = parsed;
      point.max = String(match.points.length);
      point.disabled = !match.points.length;
      point.value = '0';
      showSummary(match);
      steps.forEach(step => step.hidden = false);
      preview();
    } catch { if (current === revision) setStatus(fileStatus, labels.invalid!, true); }
  });
  for (const name of names) name.addEventListener('input', () => { resetDownload(); preview(); });
  const move = (value: number) => {
    point.value = String(value);
    resetDownload();
    preview();
  };
  point.addEventListener('input', () => move(Number(point.value)));
  previous.addEventListener('click', () => move(Number(point.value) - 1));
  next.addEventListener('click', () => move(Number(point.value) + 1));

  generate.addEventListener('click', async () => {
    if (!match || generate.disabled) return;
    const fromPoint = Number(point.value);
    const controls = [generate, file, point, previous, next, ...names];
    const enabled = controls.map(c => !c.disabled);
    controls.forEach(c => c.disabled = true);
    setStatus(status, labels.working!);
    try {
      const { blob, durationMs } = await renderScoreMp4(match, teamNames(), fromPoint, boardLabels);
      download.href = URL.createObjectURL(blob);
      download.download = `${labels.file}${fromPoint ? `-${singlePoint}-${fromPoint}` : ''}.mp4`;
      generate.hidden = true;
      download.hidden = editHelp.hidden = false;
      const size = new Intl.NumberFormat(language, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 }).format(blob.size / 1e6);
      setStatus(status, `${labels.ready} · ${durationText(durationMs)} · ${size}`);
      download.focus();
      download.click();
    } catch (error) {
      setStatus(status, error instanceof Error && error.message === 'unsupported-avc' ? labels.unsupported! : labels.failed!, true);
    } finally {
      controls.forEach((c, i) => c.disabled = !enabled[i]);
    }
  });
}
