import demo from '../../examples/video_score_v1.json?raw';
import {
  adjacentPointTime, clipEndMs, durationText, elapsed, parseVideoScore, pointLabel,
  nextServer, recordedMs, scoreAt, scoreIndexAtTime, setsText, type Board, type ClipRange, type VideoScore,
} from './videoScore';
import { readScoreLink } from './videoScoreLink';
import { drawBoard, type Roster } from './videoScoreBoard';
import { setupPlayers } from './studioPlayers';
import { flagCodes } from './flags';
import {
  boardPlace, formatFor, maxFinishedMs, maxShortMs, needsFraming, videoFormats, type EdgeMargin, type Framing, type VideoFormat,
} from './videoFormats';
import { canEncodeScoreMp4, renderFinishedMp4, renderScoreMp4 } from './videoScoreMp4';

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
  const nameFormat = $('name-format');
  const playerFields = root.querySelector('.names')!;
  const tryDemo = $<HTMLButtonElement>('try-demo');
  const steps = [...root.querySelectorAll<HTMLElement>('[data-needs-file]')];
  const canvas = $<HTMLCanvasElement>('score-board');
  const panelColor = $<HTMLInputElement>('panel-color');
  const pointsColor = $<HTMLInputElement>('points-color');
  const resetColors = $<HTMLButtonElement>('reset-colors');
  const playhead = $<HTMLInputElement>('playhead');
  const previous = $<HTMLButtonElement>('previous-point');
  const next = $<HTMLButtonElement>('next-point');
  const trim = $<HTMLFieldSetElement>('trim');
  const start = $<HTMLInputElement>('trim-start');
  const end = $<HTMLInputElement>('trim-end');
  const startHere = $<HTMLButtonElement>('start-here');
  const endHere = $<HTMLButtonElement>('end-here');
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
  const boardLabels = { points: labels.shortPoints!, star: labels.star!, golden: labels.golden! };
  const players = setupPlayers(root, language, () => {
    resetExport();
    if (!example.hidden) drawExample();
    refresh();
  });
  function drawExample() {
    const player = (name: string, country: string) => ({ name: players.displayName(name), flag: flagCodes.indexOf(country) });
    const exampleRoster: Roster = {
      atlas: players.atlas, orders: [{ set: 2, firstTeam: 'B', firstA: 2 }],
      teams: [
        { label: 'A', players: [player('Inès Martin-Lefèvre', 'FR'), player('Lucía Fernández Ruiz', 'ES')] },
        { label: 'B', players: [player('Tiago Monteiro Silva', 'PT'), player('Alba Rossi', 'IT')] },
      ],
    };
    drawBoard(example.querySelector('canvas')!, {
      sets: [[6, 4], [3, 2]], points: [2, 3], tieBreak: false, decidingPoint: false,
    }, exampleRoster, boardLabels);
  }
  drawExample();
  players.atlas.addEventListener('load', () => { drawExample(); refresh(); });

  const singlePoint = labels.point!.toLocaleLowerCase(language);
  const decimal = new Intl.NumberFormat(language).formatToParts(1.5).find(part => part.type === 'decimal')?.value ?? '.';
  const sizeText = (bytes: number) => {
    const [divisor, unit] = bytes < 1e6 ? [1e3, 'kilobyte'] : [1e6, 'megabyte'];
    return new Intl.NumberFormat(language, { style: 'unit', unit, maximumFractionDigits: 1 }).format(Math.max(0.1, bytes / divisor));
  };
  const controls = [
    file, tryDemo, ...players.controls, panelColor, pointsColor, resetColors, playhead, previous, next, start, end, startHere, endHere, clipFile, removeClip, align,
    ...formats, ...framings, ...margins, ...kinds,
  ];

  let match: VideoScore | undefined;
  let revision = 0;
  let matchTime = 0;
  let matchTrim: ClipRange = { startMs: 0, endMs: 0 };
  let videoTrim: ClipRange = { startMs: 0, endMs: 0 };
  let clip: File | undefined;
  let videoUrl: string | undefined;
  let offsetMs: number | undefined;
  let canEncode: boolean | undefined;
  let exporting: AbortController | undefined;
  let exportFile: File | undefined;

  const boardStyle = () => ({ panel: panelColor.value, points: pointsColor.value });
  const setStatus = (element: HTMLElement, message: string, error = false) => {
    element.textContent = message;
    element.classList.toggle('error', error);
  };

  const finished = () => Boolean(videoUrl) && chosen(kinds).value === 'finished';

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
    if (!videoUrl) return matchTrim;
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
    const tooLong = finished() && length > maxFinishedMs;
    duration.value = length > 0 ? labels.duration + ' · ' + timecode(length) : '';
    note.textContent = videoUrl && !selected ? labels.syncFirst!
      : tooLong ? labels.tooLong!
      : finished() && chosen(formats).value === 'vertical' && length > maxShortMs ? labels.shortLimit! : '';
    $('export-kind').hidden = !videoUrl;
    $('generate-finished').hidden = !finished();
    $('generate-scoreboard').hidden = $('placement').hidden = finished();
    generate.disabled = Boolean(exporting) || !canEncode || length <= 0 || tooLong;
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

  canEncodeScoreMp4().then(supported => {
    canEncode = supported;
    if (!supported) setStatus(status, labels.unsupported!, true);
    updateExport();
  });

  function scoreText(state: Board) {
    const set = state.sets.length;
    return [
      labels.set + ' ' + set,
      state.sets.at(-1)!.join('–'),
      state.points === null ? labels.finished : undefined,
      state.tieBreak ? labels.tieBreak : state.pointKind === 'SP' ? labels.star : state.pointKind === 'GP' ? labels.golden : state.decidingPoint ? labels.deciding : undefined,
      state.points === null ? undefined : [pointLabel(state, 0), pointLabel(state, 1)].join('–'),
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
    const index = scoreIndexAtTime(match, localMs + (offsetMs ?? 0));
    const { state } = scoreAt(match, index);
    playhead.value = String(localMs);
    previous.disabled = Boolean(exporting) || adjacentTime(localMs, -1) === undefined;
    next.disabled = Boolean(exporting) || adjacentTime(localMs, 1) === undefined;
    time.value = [timecode(localMs), localMs + (offsetMs ?? 0) === 0 ? labels.initial : undefined, scoreText(state)].filter(Boolean).join(' · ');
    playhead.setAttribute('aria-valuetext', time.value);
    const roster = players.roster;
    const server = nextServer(state, roster.orders);
    const pointsHeading = state.tieBreak ? labels.tieBreak : state.pointKind === 'SP' ? labels.star :
      state.pointKind === 'GP' ? labels.golden : state.decidingPoint ? labels.deciding : labels.points;
    $<HTMLOutputElement>('score-description').value = roster.teams.map((team, i) => [
      team.label, team.players.map(player => player.name).join(' / '),
      ...(server?.team === i ? [labels.serving + ' · ' + (server.player === undefined ? team.label : team.players[server.player].name)] : []), ...state.sets.map((set, index) => `${labels.set} ${index + 1} · ${set[i]}`),
      ...(state.points ? [`${pointsHeading} · ${pointLabel(state, i)}`] : []),
    ].join(', ')).join(' / ');
    startHere.disabled = Boolean(exporting) || localMs >= timelineEnd();
    endHere.disabled = Boolean(exporting) || localMs <= 0;
    drawBoard(canvas, state, roster, boardLabels, boardStyle());
    for (const guide of guides) guide.getContext('2d')!.drawImage(canvas, 0, 0, guide.width, guide.height);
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
    trim.hidden = Boolean(videoUrl) && !synced;
    if (!trim.hidden) showTrim();
    align.disabled = video.hidden;
    $('align-label').hidden = $('sync-hint').hidden = synced;
    $('realign-label').hidden = !synced;
    if (canEncode === false) setStatus(status, labels.unsupported!, true);
    showFrame();
    updateExport();
  }

  function resetClip() {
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

  async function importScore(name: string, data: Promise<string> | string) {
    const current = ++revision;
    match = undefined;
    steps.forEach(step => step.hidden = true);
    example.hidden = false;
    example.before(nameFormat);
    drawExample();
    summary.hidden = true;
    fileName.textContent = name;
    setStatus(fileStatus, '');
    resetExport();
    resetClip();
    clipFile.value = '';
    try {
      const parsed = parseVideoScore(await data);
      if (current !== revision) return;
      match = parsed;
      const final = scoreAt(parsed, parsed.points.length).state;
      const length = recordedMs(parsed);
      summary.textContent = ' · ' + [
        setsText(final),
        length === null ? null : durationText(length),
        parsed.points.length + ' ' + (parsed.points.length === 1 ? singlePoint : labels.points),
      ].filter(Boolean).join(' · ');
      matchTime = 0;
      matchTrim = { startMs: 0, endMs: clipEndMs(parsed) };
      players.reset(parsed);
      example.hidden = true;
      playerFields.after(nameFormat);
      summary.hidden = false;
      steps.forEach(step => step.hidden = false);
      refresh();
    } catch {
      if (current !== revision) return;
      setStatus(fileStatus, name === labels.app ? labels.linkInvalid! : labels.invalid!, true);
    }
  }

  file.addEventListener('change', () => {
    const input = file.files?.[0];
    if (!input) return;
    file.value = '';
    void importScore(input.name, input.size <= maxScoreBytes ? input.text() : '');
  });
  tryDemo.hidden = false;
  tryDemo.addEventListener('click', () => void importScore(labels.demo!, demo));
  function importFragment() {
    const fragment = location.hash;
    if (!fragment.startsWith('#score-')) return;
    history.replaceState(history.state, '', location.pathname + location.search);
    void importScore(labels.app!, readScoreLink(fragment));
  }
  window.addEventListener('hashchange', importFragment);
  importFragment();

  for (const field of [panelColor, pointsColor]) field.addEventListener('input', () => { resetExport(); refresh(); });
  resetColors.addEventListener('click', () => {
    for (const color of [panelColor, pointsColor]) color.value = color.defaultValue;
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
  for (const option of [...formats, ...framings, ...margins, ...kinds]) {
    option.addEventListener('change', () => { resetExport(); refresh(); });
  }

  clipFile.addEventListener('change', () => {
    const input = clipFile.files?.[0];
    if (!input) return;
    resetClip();
    resetExport();
    clip = input;
    clipName.textContent = input.name;
    videoUrl = URL.createObjectURL(input);
    video.src = videoUrl;
    clipControls.hidden = false;
    refresh();
  });
  function removeVideo(error = false) {
    resetClip();
    resetExport();
    clipFile.value = '';
    if (error) setStatus(clipStatus, labels.clipInvalid!, true);
    refresh();
  }
  removeClip.addEventListener('click', () => removeVideo());
  video.addEventListener('loadedmetadata', () => {
    if (!videoUrl) return;
    if (!Number.isFinite(video.duration) || Math.round(video.duration * 1000) < 1) return removeVideo(true);
    const format = formatFor(video.videoWidth, video.videoHeight);
    for (const option of formats) option.checked = option.value === format;
    videoTrim = { startMs: 0, endMs: Math.round(video.duration * 1000) };
    video.hidden = false;
    refresh();
  });
  video.addEventListener('error', () => { if (videoUrl) removeVideo(true); });
  for (const event of ['timeupdate', 'seeked']) video.addEventListener(event, () => {
    if (offsetMs !== undefined) showPosition(Math.round(video.currentTime * 1000));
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
    const current = revision;
    const asFinished = finished();
    const enabled = controls.map(control => !control.disabled);
    const work = exporting = new AbortController();
    controls.forEach(control => control.disabled = true);
    updateExport();
    setStatus(status, labels.working!);
    progress.value = 0;
    cancel.hidden = progress.hidden = !asFinished;
    // A phone that locks its screen suspends the page, and the export with it.
    const wakeLock = asFinished ? navigator.wakeLock?.request('screen').catch(() => undefined) : undefined;
    try {
      const roster = players.roster;
      if (roster.teams.some(team => team.players.some(player => player.flag >= 0))) await roster.atlas.decode();
      const { blob, lostSound } = asFinished
        ? await renderFinishedMp4(match, roster, boardLabels, {
            clip: clip!, range: { ...videoTrim }, offsetMs: offsetMs!, signal: work.signal,
            format: chosen(formats).value as VideoFormat, framing: chosen(framings).value as Framing,
            margin: chosen(margins).value as EdgeMargin, style: boardStyle(),
            onProgress: value => { progress.value = value; },
          })
        : { blob: await renderScoreMp4(match, roster, selected, boardLabels, boardStyle()), lostSound: false };
      if (current !== revision) return;
      const name = asFinished ? labels.finishedFile! : videoUrl ? labels.overlayFile!
        : labels.file + (selected.startMs ? '-' + selected.startMs + 'ms' : '');
      exportFile = new File([blob], name + '.mp4', { type: 'video/mp4' });
      download.href = URL.createObjectURL(exportFile);
      download.download = exportFile.name;
      generate.hidden = true;
      share.hidden = !navigator.canShare?.({ files: [exportFile] });
      download.hidden = false;
      editHelp.hidden = asFinished;
      download.classList.toggle('secondary', !share.hidden);
      $('manual-help').hidden = Boolean(videoUrl);
      $('synced-help').hidden = !videoUrl;
      $('overlay-start').textContent = timecode(videoTrim.startMs);
      setStatus(status, [
        asFinished ? labels.finishedReady : labels.ready, timecode(selected.endMs - selected.startMs), sizeText(blob.size),
        lostSound ? labels.noSound : undefined,
      ].filter(Boolean).join(' · '));
      (share.hidden ? download : share).focus();
    } catch (error) {
      if (current !== revision) return;
      const reason = error instanceof Error ? error.message : '';
      if (work.signal.aborted) setStatus(status, labels.canceled!);
      else setStatus(status, reason === 'unsupported-avc' ? labels.unsupported!
        : reason === 'unsupported-clip' ? labels.clipUnsupported! : labels.failed!, true);
    } finally {
      void wakeLock?.then(lock => lock?.release());
      exporting = undefined;
      cancel.hidden = progress.hidden = true;
      controls.forEach((control, index) => control.disabled = !enabled[index]);
      refresh();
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
