import { setupRecaps } from './studioRecaps';
import { exampleMatch } from './studioDemo';
import { setupAppearance } from './studioAppearance';
import { localSavePicker, pickDestination } from './studioSave';
import {
  adjacentPointTime, clipEndMs, durationText, elapsed, parseVideoScore, pointLabel,
  nextServer, recordedMs, scoreAt, scoreMoment, scoreIndexAtTime, setsText, type Board, type ClipRange, type VideoScore,
} from './videoScore';
import { readScoreLink } from './videoScoreLink';
import { drawBoard, type Roster } from './videoScoreBoard';
import { examplePlayers, setupPlayers } from './studioPlayers';
import { flagCodes } from './flags';
import {
  boardPlace, formatFor, encodingFor, exportMode, maxBufferedMs, maxFinishedMs, maxShortMs, needsFraming, videoFormats,
  type Resolution, type EdgeMargin, type Framing, type VideoFormat,
} from './videoFormats';
import { canEncodeScore, renderFinishedMp4, renderScoreOverlay, type OverlayFormat } from './videoScoreMp4';

const maxScoreBytes = 8 * 1024 * 1024;

export function initStudio() {
  const root = document.querySelector<HTMLElement>('#score-studio')!;
  const labels = root.dataset;
  const $ = <T extends HTMLElement>(id: string) => root.querySelector<T>('#' + id)!;
  const file = $<HTMLInputElement>('score-file');
  const fileName = $('file-name');
  const fileStatus = $('file-status');
  const summary = $('score-summary');
  const example = $('score-example');
  const tryDemo = $<HTMLButtonElement>('try-demo');
  const replace = $<HTMLInputElement>('replace-file');
  const tabs = [...root.querySelectorAll<HTMLButtonElement>('.stages button')];
  const links = [...root.querySelectorAll<HTMLButtonElement>('[data-next]')];
  const magnifier = $<HTMLDialogElement>('magnifier');
  const resolution = $<HTMLSelectElement>('resolution');
  const overlay = $<HTMLSelectElement>('overlay-format');
  const overlayFormat = () => overlay.value as OverlayFormat;
  const savePicker = localSavePicker();
  $('fit-download').hidden = !!savePicker;
  $('fit-disk').hidden = !savePicker;
  const appearance = setupAppearance(root);
  const canvas = $<HTMLCanvasElement>('score-board');
  const playhead = $<HTMLInputElement>('playhead');
  const previous = $<HTMLButtonElement>('previous-point');
  const next = $<HTMLButtonElement>('next-point');
  const trim = $<HTMLFieldSetElement>('trim');
  const start = $<HTMLInputElement>('trim-start');
  const end = $<HTMLInputElement>('trim-end');
  const startHere = $<HTMLButtonElement>('start-here');
  const endHere = $<HTMLButtonElement>('end-here');
  const fullRange = $<HTMLButtonElement>('all-time');
  const fitLimit = $<HTMLButtonElement>('fit-limit');
  const time = $<HTMLOutputElement>('score-time');
  const clipFile = $<HTMLInputElement>('clip-file');
  const video = $<HTMLVideoElement>('clip-video');
  const clipName = $('clip-name');
  const clipControls = $('clip-controls');
  const preview = $('preview');
  const guides = [...root.querySelectorAll<HTMLCanvasElement>('.guide canvas')];
  const radios = (name: string) => [...root.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)];
  const formats = radios('video-format'), framings = radios('framing'), margins = radios('edge-margin'), kinds = radios('export-kind');
  const chosen = (options: HTMLInputElement[]) => options.find(option => option.checked)!;
  const align = $<HTMLButtonElement>('align-clip');
  const removeClip = $<HTMLButtonElement>('remove-clip');
  const clipStatus = $('clip-status');
  const duration = $<HTMLOutputElement>('export-duration');
  const note = $('export-note');
  const cancel = $<HTMLButtonElement>('cancel-export');
  const progress = $<HTMLProgressElement>('export-progress');
  const generate = $<HTMLButtonElement>('generate');
  const download = $<HTMLAnchorElement>('download');
  const share = $<HTMLButtonElement>('share-video');
  const status = $('studio-status');
  const editHelp = $('edit-help');
  const language = document.documentElement.lang;
  const players = setupPlayers(root, language, () => {
    resetExport();
    if (match) cards.load(match);
    refresh();
  });
  const cards = setupRecaps(root, () => players.roster);
  function drawExample() {
    const demo = exampleMatch();
    const player = ([name, country]: string[]) => ({ name, boardName: players.displayName(name), flag: flagCodes.indexOf(country) });
    const exampleRoster: Roster = {
      atlas: players.atlas, orders: demo.serviceOrders,
      teams: [
        { label: 'A', players: examplePlayers.slice(0, 2).map(player) },
        { label: 'B', players: examplePlayers.slice(2).map(player) },
      ],
    };
    drawBoard(example.querySelector('canvas')!, demo.initial, exampleRoster, demo.matchFormat, appearance.read());
  }
  drawExample();
  players.atlas.addEventListener('load', () => { drawExample(); refresh(); });

  const singlePoint = labels.point!.toLocaleLowerCase(language);
  const decimal = new Intl.NumberFormat(language).formatToParts(1.5).find(part => part.type === 'decimal')?.value ?? '.';
  const sizeText = (bytes: number) => {
    const [divisor, unit] = bytes >= 1e9 ? [1e9, 'gigabyte'] : bytes < 1e6 ? [1e3, 'kilobyte'] : [1e6, 'megabyte'];
    return new Intl.NumberFormat(language, { style: 'unit', unit, maximumFractionDigits: 1 }).format(Math.max(0.1, bytes / divisor));
  };
  const controls = [
    file, replace, tryDemo, resolution, overlay, ...tabs, ...links, ...players.controls, ...appearance.controls,
    playhead, previous, next, start, end, startHere, endHere, fullRange, fitLimit, clipFile, removeClip, align,
    ...formats, ...framings, ...margins, ...kinds,
  ];

  let match: VideoScore | undefined;
  let matchTime = 0;
  let inDemo = false;
  let matchTrim: ClipRange = { startMs: 0, endMs: 0 };
  let videoTrim: ClipRange = { startMs: 0, endMs: 0 };
  let clip: File | undefined;
  let videoUrl: string | undefined;
  let clipRequest = 0;
  let offsetMs: number | undefined;
  let encoders: Record<OverlayFormat, boolean> | undefined;
  let exporting: AbortController | undefined;
  let exportFile: File | undefined;

  const boardStyle = appearance.read;
  const setStatus = (element: HTMLElement, message: string, error = false) => {
    element.textContent = message;
    element.classList.toggle('error', error);
  };

  function stage(id: string, focus = false) {
    if (id === 'recaps') video.pause();
    cards.stage(id === 'recaps');
    for (const tab of tabs) {
      const selected = tab.id === 'tab-' + id;
      tab.setAttribute('aria-pressed', String(selected));
      $(tab.getAttribute('aria-controls')!).hidden = !selected;
      if (focus && selected) tab.focus({ preventScroll: true });
    }
    if (focus) {
      const target = matchMedia('(max-width: 55rem)').matches ? $('stages') : $('workspace');
      target.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  }

  for (const tab of tabs) tab.addEventListener('click', () => stage(tab.id.slice(4)));
  for (const button of links) button.addEventListener('click', () => stage(button.dataset.next!, true));
  $('close-magnifier').addEventListener('click', () => magnifier.close());
  for (const button of root.querySelectorAll('[data-zoom]')) {
    button.addEventListener('click', () => {
      const source = match ? canvas : example.querySelector('canvas')!;
      const enlarged = magnifier.querySelector('canvas')!;
      enlarged.height = source.height;
      enlarged.getContext('2d')!.drawImage(source, 0, 0);
      magnifier.showModal();
    });
  }

  const finished = () => chosen(kinds).value === 'finished';
  const quality = () => Number(resolution.value) as Resolution;

  function resetExport() {
    exporting?.abort();
    if (download.href) URL.revokeObjectURL(download.href);
    download.removeAttribute('href');
    exportFile = undefined;
    share.hidden = download.hidden = editHelp.hidden = true;
    generate.hidden = false;
    setStatus(status, '');
  }

  // Trim handles use the local clock of the match or the synced video.
  // Only the renderer needs their positions on the recorded match clock.
  function range(): ClipRange | undefined {
    if (!match) return;
    if (!videoUrl) return finished() ? undefined : matchTrim;
    if (offsetMs !== undefined) {
      return { startMs: offsetMs + videoTrim.startMs, endMs: offsetMs + videoTrim.endMs };
    }
  }

  function timecode(ms: number) {
    const fraction = ms % 1000;
    if (!fraction) return elapsed(ms);
    const digits = String(fraction).padStart(3, '0').replace(/0+$/, '');
    return elapsed(ms) + decimal + digits;
  }

  function updateExport() {
    const selected = range();
    const length = selected ? selected.endMs - selected.startMs : 0;
    const videoExport = finished();
    const mode = exportMode(length, !!savePicker);
    const tooLong = videoExport && mode === 'trim';
    fitLimit.hidden = !tooLong;
    const limit = savePicker ? labels.longLimit! : labels.tooLong!;
    const needsTrim = !video.hidden && videoExport && exportMode(videoTrim.endMs - videoTrim.startMs, !!savePicker) === 'trim';
    for (const hint of [$('clip-limit'), $('trim-limit')]) {
      hint.hidden = !needsTrim;
      hint.textContent = needsTrim ? limit : '';
    }
    duration.value = length > 0 ? labels.duration + ' · ' + timecode(length) : '';
    note.textContent = match && !selected ? labels.syncFirst!
      : tooLong ? limit
      : videoExport && chosen(formats).value === 'vertical' && length > maxShortMs ? labels.shortLimit! : '';
    $('export-sync').hidden = !!selected;
    $('export-trim').hidden = !tooLong;
    $('quality').hidden = !videoExport || !selected || !!exporting;
    $('save-hint').hidden = mode !== 'disk';
    $('overlay-options').hidden = videoExport;
    $('overlay-hint').hidden = overlayFormat() !== 'webm';
    const size = (fps: number) => sizeText(encodingFor(fps, quality()).bitrate * length / 8000);
    $('estimate').textContent = length ? labels.estimate + ' · ' + size(30) + ' – ' + size(60) : '';
    $('generate-finished').hidden = !videoExport;
    $('generate-scoreboard').hidden = $('placement').hidden = videoExport;
    const supported = encoders?.[videoExport ? 'mp4' : overlayFormat()];
    if (supported === false) setStatus(status, labels.unsupported!, true);
    generate.disabled = Boolean(exporting) || !supported || length <= 0 || tooLong;
  }

  /** The preview uses the same frame and scoreboard position as the finished video. */
  function showFrame() {
    const framed = !video.hidden;
    preview.classList.toggle('framed', framed);
    $('video-format').hidden = !framed;
    if (!framed) return preview.removeAttribute('style');
    const option = chosen(formats);
    const format = option.value as VideoFormat;
    const { width, height } = videoFormats[format];
    const { x, y } = boardPlace(format, chosen(margins).value as EdgeMargin);
    preview.setAttribute('style', option.dataset.style!);
    preview.style.setProperty('--board-x', 100 * x / width + '%');
    preview.style.setProperty('--board-y', 100 * y / height + '%');
    preview.style.setProperty('--framing', chosen(framings).value);
    $('framing').hidden = !needsFraming(video.videoWidth, video.videoHeight, format);
    $('edge-distance').hidden = format === 'vertical';
  }

  async function checkEncoder() {
    const style = boardStyle();
    encoders = undefined;
    updateExport();
    const [webm, mp4] = await Promise.all([canEncodeScore(style, 'webm'), canEncodeScore(style, 'mp4')]);
    if (style.layout !== boardStyle().layout) return;
    encoders = { webm, mp4 };
    for (const option of overlay.options) option.disabled = !encoders[option.value as OverlayFormat];
    if (!encoders[overlayFormat()]) overlay.value = webm ? 'webm' : 'mp4';
    refresh();
  }
  void checkEncoder();

  function scoreText(state: Board, moment: ReturnType<typeof scoreMoment>) {
    const set = state.sets.length;
    const deciding = state.pointKind === 'SP' ? 'star' : state.pointKind === 'GP' ? 'golden' : undefined;
    return [
      labels.set + ' ' + set,
      state.sets.at(-1)!.join('–'),
      state.points === null ? labels.finished : undefined,
      state.tieBreak ? labels.tieBreak : undefined,
      deciding ? labels[deciding] : state.decidingPoint ? labels.deciding : undefined,
      state.points && !deciding ? [pointLabel(state, 0), pointLabel(state, 1)].join('–') : undefined,
      moment && moment !== deciding ? labels[moment] : undefined,
    ].filter(Boolean).join(' · ');
  }

  function timelineEnd() {
    return offsetMs === undefined ? clipEndMs(match!) : Math.round(video.duration * 1000);
  }

  function adjacentTime(localMs: number, direction: -1 | 1) {
    const offset = offsetMs ?? 0;
    const at = adjacentPointTime(match!, localMs + offset, direction);
    if (at !== undefined && at >= offset && at - offset <= timelineEnd()) return at - offset;
  }

  function showPosition(localMs: number) {
    if (!match) return;
    const pointTime = localMs + (offsetMs ?? 0);
    $('match-clock').textContent = pointTime < 0 || pointTime > clipEndMs(match) ? '—' : timecode(pointTime);
    $('video-clock').textContent = video.hidden ? '—' : timecode(Math.round(video.currentTime * 1000));
    const index = scoreIndexAtTime(match, pointTime);
    const { state } = scoreAt(match, index);
    playhead.value = String(localMs);
    previous.disabled = Boolean(exporting) || adjacentTime(localMs, -1) === undefined;
    next.disabled = Boolean(exporting) || adjacentTime(localMs, 1) === undefined;
    const roster = players.roster;
    const server = nextServer(state, roster.orders);
    const moment = scoreMoment(state, match.matchFormat, server?.team);
    time.value = [timecode(localMs), pointTime === 0 && !inDemo ? labels.initial : undefined, scoreText(state, moment)].filter(Boolean).join(' · ');
    playhead.setAttribute('aria-valuetext', time.value);
    const pointsHeading = state.tieBreak ? labels.tieBreak : state.decidingPoint ? labels.deciding : labels.points;
    $<HTMLOutputElement>('score-description').value = (moment ? labels[moment] + ' · ' : '') + roster.teams.map((team, i) => [
      team.label, team.players.map(player => player.name).join(' / '),
      ...(server?.team === i ? [labels.serving + ' · ' + (server.player === undefined ? team.label : team.players[server.player].name)] : []), ...state.sets.map((set, index) => `${labels.set} ${index + 1} · ${set[i]}`),
      ...(state.points ? [`${pointsHeading} · ${pointLabel(state, i)}`] : []),
    ].join(', ')).join(' / ');
    startHere.disabled = Boolean(exporting) || localMs >= timelineEnd();
    endHere.disabled = Boolean(exporting) || localMs <= 0;
    drawBoard(canvas, state, roster, match.matchFormat, boardStyle(), finished() ? 'video' : overlayFormat());
    for (const guide of guides) {
      const height = Math.round(guide.width * canvas.height / canvas.width);
      if (guide.height !== height) guide.height = height;
      const ctx = guide.getContext('2d')!;
      ctx.clearRect(0, 0, guide.width, guide.height);
      ctx.drawImage(canvas, 0, 0, guide.width, guide.height);
    }
  }

  function seek(localMs: number) {
    if (offsetMs === undefined) {
      matchTime = localMs;
    } else {
      video.pause();
      video.currentTime = localMs / 1000;
    }
    showPosition(localMs);
  }

  function showTrim() {
    const selected = offsetMs === undefined ? matchTrim : videoTrim;
    const total = timelineEnd();
    fullRange.disabled = !!exporting || (selected.startMs === 0 && selected.endMs === total);
    start.max = end.max = String(total);
    start.value = String(selected.startMs);
    end.value = String(selected.endMs);
    start.setAttribute('aria-valuemax', String(selected.endMs - 1));
    end.setAttribute('aria-valuemin', String(selected.startMs + 1));
    for (const [control, id] of [[start, 'start-time'], [end, 'end-time']] as const) {
      const stamp = timecode(control.valueAsNumber);
      $(id).textContent = stamp;
      control.setAttribute('aria-valuetext', stamp);
    }
    trim.style.setProperty('--before', (100 * selected.startMs / total) + '%');
    trim.style.setProperty('--after', (100 * (total - selected.endMs) / total) + '%');
  }

  function refresh() {
    if (!match) return;
    const synced = offsetMs !== undefined;
    $('match-position').hidden = synced;
    $('video-position').hidden = !synced;
    playhead.setAttribute('aria-labelledby', synced ? 'video-position' : 'match-position');
    playhead.max = String(timelineEnd());
    showPosition(synced ? Math.round(video.currentTime * 1000) : matchTime);
    trim.hidden = !range();
    $('sync-required').hidden = !trim.hidden;
    $('to-trim').hidden = !synced;
    align.classList.toggle('secondary', synced);
    removeClip.hidden = !videoUrl;
    if (!trim.hidden) showTrim();
    align.disabled = video.hidden || !!exporting;
    $('align-label').hidden = $('sync-hint').hidden = synced;
    $('realign-label').hidden = !synced;
    showFrame();
    updateExport();
  }

  function resetClip() {
    clipRequest++;
    video.pause();
    video.removeAttribute('src');
    if (videoUrl) {
      video.load();
      URL.revokeObjectURL(videoUrl);
    }
    clip = videoUrl = offsetMs = undefined;
    clipName.textContent = '';
    video.hidden = clipControls.hidden = true;
    setStatus(clipStatus, '');
  }

  let importId = 0;
  async function importScore(name: string, data: Promise<string> | string | null) {
    const request = ++importId;
    setStatus(fileStatus, '');
    let parsed: VideoScore;
    try {
      parsed = data === null ? exampleMatch() : parseVideoScore(await data);
    } catch {
      if (request !== importId) return;
      setStatus(fileStatus, name === labels.app ? labels.linkInvalid! : labels.invalid!, true);
      fileStatus.scrollIntoView({ block: 'nearest' });
      return;
    }
    // The old clip, sync, selection and download stay valid until the replacement parses.
    if (request !== importId || exporting) return;
    resetExport();
    resetClip();
    clipFile.value = '';
    match = parsed;
    fileName.textContent = name;
    const final = scoreAt(parsed, parsed.points.length).state;
    const length = recordedMs(parsed);
    const info = parsed.matchInfo;
    const provider = info?.provider === 'PLAYTOMIC' ? 'Playtomic' : info?.provider === 'PISTA' ? 'Pista' : undefined;
    const booking = [provider, info?.date, info?.time, info?.venue].filter(Boolean).join(' · ');
    summary.textContent = [
      setsText(final),
      length === null ? null : durationText(length),
      parsed.points.length + ' ' + (parsed.points.length === 1 ? singlePoint : labels.points),
      booking && labels.booking + ' · ' + booking,
    ].filter(Boolean).join(' · ');
    matchTime = 0;
    matchTrim = { startMs: 0, endMs: clipEndMs(parsed) };
    inDemo = data === null;
    players.reset(parsed, inDemo);
    cards.load(parsed);
    kinds.find(option => option.value === 'scoreboard')!.checked = true;
    $('welcome').hidden = true;
    $('workspace').hidden = false;
    stage('board');
    refresh();
    fileName.focus({ preventScroll: true });
    root.scrollIntoView({ block: 'start', behavior: 'instant' });
  }

  for (const picker of [file, replace]) picker.addEventListener('change', () => {
    const input = picker.files?.[0];
    if (!input) return;
    picker.value = '';
    void importScore(input.name, input.size <= maxScoreBytes ? input.text() : '');
  });
  tryDemo.hidden = false;
  tryDemo.addEventListener('click', () => void importScore(labels.demo!, null));
  function importFragment() {
    const fragment = location.hash;
    if (!fragment.startsWith('#score-')) return;
    history.replaceState(history.state, '', location.pathname + location.search);
    void importScore(labels.app!, readScoreLink(fragment));
  }
  window.addEventListener('hashchange', importFragment);
  importFragment();

  for (const radio of radios('board-layout')) radio.addEventListener('change', () => void checkEncoder());
  appearance.listen(() => { resetExport(); refresh(); });
  fitLimit.addEventListener('click', () => {
    videoTrim.endMs = videoTrim.startMs + (savePicker ? maxFinishedMs : maxBufferedMs);
    resetExport();
    refresh();
    end.focus();
  });
  fullRange.addEventListener('click', () => {
    const selection = offsetMs === undefined ? matchTrim : videoTrim;
    selection.startMs = 0;
    selection.endMs = timelineEnd();
    resetExport();
    refresh();
  });
  playhead.addEventListener('input', () => seek(playhead.valueAsNumber));
  for (const [button, direction] of [[previous, -1], [next, 1]] as const) {
    button.addEventListener('click', () => {
      const target = adjacentTime(playhead.valueAsNumber, direction);
      if (target !== undefined) seek(target);
    });
  }
  for (const handle of [start, end]) {
    handle.addEventListener('input', () => {
      const selected = offsetMs === undefined ? matchTrim : videoTrim;
      if (handle === start) selected.startMs = Math.min(start.valueAsNumber, selected.endMs - 1);
      else selected.endMs = Math.max(end.valueAsNumber, selected.startMs + 1);
      seek(handle === start ? selected.startMs : selected.endMs);
      resetExport();
      showTrim();
      updateExport();
    });
  }
  // Dragging is coarse on a long match. A mark set past the other one starts a new selection.
  for (const button of [startHere, endHere]) {
    button.addEventListener('click', () => {
      const selected = offsetMs === undefined ? matchTrim : videoTrim;
      const at = playhead.valueAsNumber;
      if (button === startHere) {
        if (at >= selected.endMs) selected.endMs = timelineEnd();
        selected.startMs = at;
      } else {
        if (at <= selected.startMs) selected.startMs = 0;
        selected.endMs = at;
      }
      resetExport();
      showTrim();
      updateExport();
    });
  }
  for (const option of [...formats, ...framings, ...margins, ...kinds, resolution, overlay]) {
    option.addEventListener('change', () => {
      resetExport();
      refresh();
      if (option.name === 'export-kind' && finished() && !videoUrl) stage('sync', true);
    });
  }

  clipFile.addEventListener('change', async () => {
    const input = clipFile.files?.[0];
    if (!input) return;
    clipFile.value = '';
    // Validate the candidate independently before releasing an existing synchronized video.
    const request = ++clipRequest;
    const url = URL.createObjectURL(input);
    const probe = document.createElement('video');
    probe.preload = 'metadata';
    const playable = await new Promise<boolean>(resolve => {
      probe.onloadedmetadata = () => resolve(Number.isFinite(probe.duration) && probe.duration >= .001 && probe.videoWidth > 0);
      probe.onerror = () => resolve(false);
      probe.src = url;
    });
    probe.removeAttribute('src');
    probe.load();
    if (request !== clipRequest || exporting || !playable) {
      URL.revokeObjectURL(url);
      if (request === clipRequest && !playable) setStatus(clipStatus, labels.clipInvalid!, true);
      return;
    }
    resetClip();
    resetExport();
    kinds.find(option => option.value === 'finished')!.checked = true;
    clip = input;
    clipName.textContent = input.name;
    videoUrl = url;
    video.src = videoUrl;
    clipControls.hidden = false;
    refresh();
  });
  function removeVideo(error = false) {
    resetClip();
    resetExport();
    clipFile.value = '';
    kinds.find(option => option.value === 'scoreboard')!.checked = true;
    if (error) setStatus(clipStatus, labels.clipInvalid!, true);
    refresh();
  }
  removeClip.addEventListener('click', () => removeVideo());
  video.addEventListener('loadedmetadata', () => {
    if (!videoUrl || video.currentSrc !== videoUrl) return;
    if (!Number.isFinite(video.duration) || Math.round(video.duration * 1000) < 1) return removeVideo(true);
    const format = formatFor(video.videoWidth, video.videoHeight);
    for (const option of formats) option.checked = option.value === format;
    videoTrim = { startMs: 0, endMs: Math.round(video.duration * 1000) };
    video.hidden = false;
    refresh();
    stage('sync', true);
  });
  video.addEventListener('error', () => { if (videoUrl) removeVideo(true); });
  for (const event of ['timeupdate', 'seeked']) video.addEventListener(event, () => {
    if (video.hidden) return;
    if (offsetMs !== undefined) showPosition(Math.round(video.currentTime * 1000));
    else $('video-clock').textContent = timecode(Math.round(video.currentTime * 1000));
  });
  align.addEventListener('click', () => {
    if (!match) return;
    video.pause();
    const videoTime = Math.round(video.currentTime * 1000);
    if (offsetMs === undefined) {
      const offset = matchTime - videoTime;
      if (offset >= clipEndMs(match)) {
        setStatus(clipStatus, labels.clipOutside!, true);
        return;
      }
      offsetMs = offset;
      setStatus(clipStatus, labels.clipAligned!);
    } else {
      matchTime = Math.max(0, Math.min(clipEndMs(match), videoTime + offsetMs));
      offsetMs = undefined;
      setStatus(clipStatus, '');
    }
    resetExport();
    refresh();
  });

  cancel.addEventListener('click', () => exporting?.abort());
  generate.addEventListener('click', async () => {
    const selected = range();
    if (!match || !selected || generate.disabled) return;
    const asFinished = finished();
    const saveToDisk = asFinished && exportMode(selected.endMs - selected.startMs, !!savePicker) === 'disk';
    const enabled = controls.map(control => !control.disabled);
    const work = exporting = new AbortController();
    video.pause();
    controls.forEach(control => control.disabled = true);
    updateExport();
    setStatus(status, labels.working!);
    progress.value = 0;
    generate.hidden = true;
    cancel.hidden = progress.hidden = false;
    // A phone that locks its screen suspends the page, and the export with it.
    let wakeLock: Promise<WakeLockSentinel | undefined> | undefined;
    const percent = $('percent');
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    try {
      // Open the picker before any await that could lose the click's transient activation.
      const destination = saveToDisk ? await pickDestination(savePicker!, labels.finishedFile!, clip!) : undefined;
      window.addEventListener('beforeunload', warn);
      wakeLock = navigator.wakeLock?.request('screen').catch(() => undefined);
      percent.textContent = '0%';
      status.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      work.signal.throwIfAborted();
      const started = performance.now();
      let lastDisplay = 0;
      const roster = players.roster;
      const style = boardStyle();
      if (style.showFlags !== false && roster.teams.some(team => team.players.some(player => player.flag >= 0))) await roster.atlas.decode();
      const common = {
        signal: work.signal, style,
        onProgress: (value: number) => {
          const now = performance.now();
          if (now - lastDisplay < 250) return;
          lastDisplay = now;
          progress.value = value;
          const spent = now - started;
          const remaining = value > 0.01 && spent > 3000 && value < 1
            ? ' · ' + labels.remaining + ' ' + elapsed(spent * (1 - value) / value) : '';
          percent.textContent = Math.min(99, Math.floor(value * 100)) + '%' + remaining;
        },
      };
      const result = asFinished
        ? await renderFinishedMp4(match, roster, {
            ...common, clip: clip!, range: { ...videoTrim }, offsetMs: offsetMs!,
            format: chosen(formats).value as VideoFormat, framing: chosen(framings).value as Framing,
            margin: chosen(margins).value as EdgeMargin,
            resolution: quality(), destination,
            onFinalizing: () => {
              cancel.hidden = true;
              setStatus(status, labels.finalizing!);
            },
          })
        : { saved: false as const, blob: await renderScoreOverlay(match, roster, overlayFormat(), { ...common, range: selected }), lostSound: false };
      const { lostSound } = result;
      if (result.saved) {
        setStatus(status, [labels.saved, destination!.name, timecode(selected.endMs - selected.startMs),
          sizeText(result.bytes), lostSound ? labels.noSound : undefined].filter(Boolean).join(' · '));
        status.focus();
        return;
      }
      const { blob } = result;
      const name = asFinished ? labels.finishedFile! : videoUrl ? labels.overlayFile!
        : labels.file + (selected.startMs ? '-' + selected.startMs + 'ms' : '');
      const extension = asFinished ? 'mp4' : overlayFormat();
      exportFile = new File([blob], name + '.' + extension, { type: blob.type });
      download.href = URL.createObjectURL(exportFile);
      download.download = exportFile.name;
      download.textContent = download.dataset[extension]!;
      share.hidden = !navigator.canShare?.({ files: [exportFile] });
      download.hidden = false;
      editHelp.hidden = asFinished;
      download.classList.toggle('secondary', !share.hidden);
      $('manual-help').hidden = Boolean(videoUrl) || extension === 'webm';
      $('webm-help').hidden = Boolean(videoUrl) || extension !== 'webm';
      $('synced-help').hidden = !videoUrl;
      $('overlay-start').textContent = timecode(videoTrim.startMs);
      setStatus(status, [
        asFinished ? labels.finishedReady : labels.ready, timecode(selected.endMs - selected.startMs), sizeText(blob.size),
        lostSound ? labels.noSound : undefined,
      ].filter(Boolean).join(' · '));
      (share.hidden ? download : share).focus();
    } catch (error) {
      const reason = error instanceof Error ? error.message : '';
      if (work.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) setStatus(status, labels.canceled!);
      else setStatus(status, reason === 'unsupported-mp4' ? labels.unsupported!
        : reason === 'unsupported-clip' ? labels.clipUnsupported!
        : reason === 'same-name' ? labels.saveAs! : saveToDisk ? labels.saveError! : labels.failed!, true);
    } finally {
      window.removeEventListener('beforeunload', warn);
      void wakeLock?.then(lock => lock?.release()).catch(() => {});
      percent.textContent = '';
      exporting = undefined;
      cancel.hidden = progress.hidden = true;
      generate.hidden = !download.hidden;
      controls.forEach((control, index) => control.disabled = !enabled[index]);
      refresh();
      if (asFinished) status.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    }
  });

  share.addEventListener('click', async () => {
    if (!exportFile) return;
    try {
      await navigator.share({ files: [exportFile] });
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== 'AbortError') setStatus(status, labels.shareFailed!, true);
    }
  });
}
