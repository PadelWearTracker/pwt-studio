import {
  ALL_FORMATS, BlobSource, BufferTarget, CanvasSource, Conversion, Input, Mp4OutputFormat, Output, Quality, StreamTarget, canEncodeVideo,
} from 'mediabunny';
import type { BoardStyle } from './boardColors';
import { encodingFor, exportMode, outputFrame, type Resolution, type EdgeMargin, type Framing, type VideoFormat } from './videoFormats';
import { scoreAt, scoreIndexAtTime, type ClipRange, type VideoScore } from './videoScore';
import { drawBoard, panelHeight, panelWidth, type BoardLabels, type Roster } from './videoScoreBoard';

// Twice the drawing size stays sharp over 4K footage, and a still scoreboard costs almost nothing to encode.
const width = panelWidth * 2, height = panelHeight * 2;
const config = { codec: 'avc', quality: new Quality('high'), latencyMode: 'realtime' } as const;

export function canEncodeScoreMp4() {
  return canEncodeVideo('avc', { ...config, width, height }).catch(() => false);
}

export async function renderScoreMp4(match: VideoScore, roster: Roster, range: ClipRange, labels: BoardLabels, style: BoardStyle) {
  if (!await canEncodeScoreMp4()) throw new Error('unsupported-avc');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const target = new BufferTarget();
  const output = new Output({ target, format: new Mp4OutputFormat({ fastStart: 'in-memory' }) });
  const source = new CanvasSource(canvas, config);
  output.addVideoTrack(source);
  await output.start();
  try {
    const { startMs, endMs } = range;
    const index = scoreIndexAtTime(match, startMs);
    let at = startMs, state = scoreAt(match, index).state;
    const add = async (until: number) => {
      drawBoard(canvas, state, roster, labels, style);
      await source.add((at - startMs) / 1000, (until - at) / 1000, { keyFrame: true });
    };
    for (const point of match.points.slice(index)) {
      if (point.atMs >= endMs) break;
      if (point.atMs > at) await add(point.atMs);
      at = point.atMs;
      state = point.scoreAfter;
    }
    await add(endMs);
    source.close();
    await output.finalize();
    if (!target.buffer) throw new Error('encoding-failed');
    return new Blob([target.buffer], { type: 'video/mp4' });
  } catch (error) {
    if (output.state !== 'finalized' && output.state !== 'canceled') await output.cancel();
    throw error;
  }
}

export interface FinishedVideo {
  clip: Blob;
  destination?: FileSystemFileHandle;
  resolution: Resolution;
  /** The part of the clip to keep, on the clip's own clock. */
  range: ClipRange;
  /** Match time at the start of the clip. */
  offsetMs: number;
  format: VideoFormat;
  framing: Framing;
  margin: EdgeMargin;
  style: BoardStyle;
  signal: AbortSignal;
  onProgress: (progress: number) => void;
  onFinalizing: () => void;
}

/** Draw the scoreboard on the clip itself. Sound is kept when the browser can carry it over. */
export async function renderFinishedMp4(match: VideoScore, roster: Roster, labels: BoardLabels, options: FinishedVideo) {
  const { clip, range, offsetMs, format, framing, margin, style, signal, onProgress } = options;
  if (exportMode(range.endMs - range.startMs, !!options.destination) === 'trim') throw new Error('unsupported-clip');
  const frame = outputFrame(format, margin, options.resolution);
  const place = frame.board;
  const canvas = document.createElement('canvas');
  canvas.width = frame.width;
  canvas.height = frame.height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('canvas');
  const board = document.createElement('canvas');
  board.width = place.width;
  board.height = place.width * panelHeight / panelWidth;
  let drawn: number | undefined;

  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(clip) });
  let file: FileSystemWritableFileStream | undefined;
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) throw new Error('unsupported-clip');
    const { averagePacketRate } = await video.computePacketStats(120);
    const { bitrate, frameRate } = encodingFor(averagePacketRate, options.resolution);
    signal.throwIfAborted();
    // StreamTarget closes its stream even on cancel. Commit the actual file only after
    // a successful conversion, so cancel and write failures preserve any previous file.
    file = await options.destination?.createWritable();
    const target = file
      ? new StreamTarget(new WritableStream({ write: chunk => file!.write(chunk) }), { chunked: true })
      : new BufferTarget();
    let bytes = 0;
    if (file) target.on('write', ({ end }) => { bytes = Math.max(bytes, end); });
    const conversion = await Conversion.init({
      input,
      output: new Output({ target, format: new Mp4OutputFormat({ fastStart: false }) }),
      trim: { start: range.startMs / 1000, end: range.endMs / 1000 },
      // A phone clip can carry the place it was filmed. Nothing of that belongs in a video made to be posted.
      tags: {},
      showWarnings: false,
      video: track => track.id !== video.id ? { discard: true } : {
        codec: 'avc',
        quality: new Quality({ bitrate }),
        frameRate,
        processedWidth: frame.width,
        processedHeight: frame.height,
        process: sample => {
          const index = scoreIndexAtTime(match, Math.round(sample.timestamp * 1000) + range.startMs + offsetMs);
          if (index !== drawn) drawBoard(board, scoreAt(match, drawn = index).state, roster, labels, style);
          ctx.fillStyle = 'black';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          sample.drawWithFit(ctx, { fit: framing });
          ctx.drawImage(board, place.x, place.y);
          return canvas;
        },
      },
    });
    const kept = (type: string) => conversion.utilizedTracks.some(track => track.type === type);
    if (!conversion.isValid || !kept('video')) throw new Error('unsupported-clip');
    conversion.onProgress = onProgress;
    const cancel = () => void conversion.cancel();
    signal.addEventListener('abort', cancel);
    try {
      signal.throwIfAborted();
      await conversion.execute();
    } catch (error) {
      if (conversion.state !== 'canceled') await conversion.cancel();
      throw error;
    } finally {
      signal.removeEventListener('abort', cancel);
    }
    signal.throwIfAborted();
    const lostSound = !kept('audio') && conversion.discardedTracks.some(({ track }) => track.type === 'audio');
    if (file) {
      options.onFinalizing();
      await file.close();
      file = undefined;
      return { saved: true as const, bytes, lostSound };
    }
    if (!(target instanceof BufferTarget) || !target.buffer) throw new Error('encoding-failed');
    return { saved: false as const, blob: new Blob([target.buffer], { type: 'video/mp4' }), lostSound };
  } finally {
    await file?.abort().catch(() => {});
    input.dispose();
  }
}
