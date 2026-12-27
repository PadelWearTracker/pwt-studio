import {
  ALL_FORMATS, BlobSource, BufferTarget, CanvasSource, Conversion, EncodedPacket, EncodedVideoPacketSource,
  Input, Mp4OutputFormat, Output, Quality, StreamTarget,
} from 'mediabunny';
import type { BoardStyle } from './boardColors';
import { encodingFor, exportMode, outputFrame, type Resolution, type EdgeMargin, type Framing, type VideoFormat } from './videoFormats';
import { scoreAt, scoreIndexAtTime, type ClipRange, type VideoScore } from './videoScore';
import { drawBoard, panelHeight, panelWidth, type BoardLabels, type Roster } from './videoScoreBoard';

// Twice the drawing size stays sharp over 4K footage.
const width = panelWidth * 2;
const frameRate = 30;
// H.264 Constrained Baseline has no B-frames. Any prefix of a group starting with a key frame
// can be played on its own, including when the next score interrupts the group.
const config = (style: BoardStyle): VideoEncoderConfig => ({
  codec: 'avc1.42401f', width, height: panelHeight(style) * 2, framerate: frameRate, bitrate: 2_000_000, latencyMode: 'quality',
});

export async function canEncodeScoreMp4(style: BoardStyle) {
  try { return !!(await VideoEncoder.isConfigSupported(config(style))).supported; }
  catch { return false; }
}

interface ScoreboardExport {
  /** Match clock for an overlay, clip clock for a finished video. */
  range: ClipRange;
  style: BoardStyle;
  signal: AbortSignal;
  onProgress: (progress: number) => void;
}

// A still only needs one independently decodable group. Reuse it for longer rallies
// so a full match does not require encoding hundreds of thousands of identical frames.
async function encodeStill(encoder: VideoEncoder, canvas: HTMLCanvasElement, start: number, length: number) {
  const still = new VideoFrame(canvas, { timestamp: 0 });
  try {
    for (let i = 0; i < length; i++) {
      const frame = new VideoFrame(still, { timestamp: Math.round((start + i) * 1e6 / frameRate) });
      try { encoder.encode(frame, { keyFrame: i === 0 }); }
      finally { frame.close(); }
    }
    await encoder.flush();
  } finally {
    still.close();
  }
}

export async function renderScoreMp4(
  match: VideoScore, roster: Roster, labels: BoardLabels,
  { range, style, signal, onProgress }: ScoreboardExport,
) {
  if (!await canEncodeScoreMp4(style)) throw new Error('unsupported-avc');
  const canvas = document.createElement('canvas');
  const settings = config(style);
  canvas.width = settings.width;
  canvas.height = settings.height;
  const target = new BufferTarget();
  const output = new Output({ target, format: new Mp4OutputFormat({ fastStart: 'in-memory' }) });
  const source = new EncodedVideoPacketSource('avc');
  output.addVideoTrack(source, { frameRate });
  const group: { packet: EncodedPacket; meta?: EncodedVideoChunkMetadata }[] = [];
  let encoderError: DOMException | undefined;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => group.push({ packet: EncodedPacket.fromEncodedChunk(chunk), meta }),
    error: error => { encoderError = error; },
  });
  try {
    await output.start();
    encoder.configure(settings);
    const { startMs, endMs } = range;
    // Editors can skip minutes-long still frames. Round absolute boundaries on one
    // 30 fps clock so rounding individual rallies never shifts the rest of the match.
    const frames = Math.max(1, Math.round((endMs - startMs) * frameRate / 1000));
    let frame = 0;
    for (let i = scoreIndexAtTime(match, startMs); frame < frames; i++) {
      signal.throwIfAborted();
      const next = match.points[i];
      // Keep a frame for the last visible score even if its hold is shorter than 1/30 s.
      const until = next && next.atMs < endMs
        ? Math.min(frames - 1, Math.ceil((next.atMs - startMs) * frameRate / 1000))
        : frames;
      if (until <= frame) continue;
      drawBoard(canvas, scoreAt(match, i).state, roster, labels, style);
      const length = Math.min(until - frame, 3 * frameRate);
      group.length = 0;
      await encodeStill(encoder, canvas, frame, length);
      signal.throwIfAborted();
      if (group.length !== length || group[0].packet.type !== 'key') throw new Error('encoding-failed');
      const first = frame;
      for (; frame < until; frame++) {
        const { packet, meta } = group[(frame - first) % length];
        await source.add(packet.clone({ timestamp: frame / frameRate, duration: 1 / frameRate }), meta);
      }
      onProgress(frame / frames);
    }
    source.close();
    await output.finalize();
    signal.throwIfAborted();
    if (!target.buffer) throw new Error('encoding-failed');
    return new Blob([target.buffer], { type: 'video/mp4' });
  } catch (error) {
    if (output.state !== 'finalized' && output.state !== 'canceled') await output.cancel();
    throw encoderError ?? error;
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
}

export interface FinishedVideo extends ScoreboardExport {
  clip: Blob;
  destination?: FileSystemFileHandle;
  resolution: Resolution;
  /** Match time at the start of the clip. */
  offsetMs: number;
  format: VideoFormat;
  framing: Framing;
  margin: EdgeMargin;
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

/** A standalone insert for the editor. It never shifts the synced clip or its sound. */
export async function renderRecapMp4(paint: (canvas: HTMLCanvasElement, seconds: number) => void,
                                    signal: AbortSignal, onProgress: (progress: number) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = 1920;
  canvas.height = 1080;
  const target = new BufferTarget();
  const output = new Output({ target, format: new Mp4OutputFormat({ fastStart: 'in-memory' }) });
  const source = new CanvasSource(canvas, { codec: 'avc', bitrate: 8_000_000 });
  output.addVideoTrack(source, { frameRate });
  try {
    await output.start();
    const frames = 8 * frameRate;
    for (let frame = 0; frame < frames; frame++) {
      signal.throwIfAborted();
      if (frame <= 2 * frameRate) paint(canvas, frame / frameRate);
      await source.add(frame / frameRate, 1 / frameRate);
      onProgress((frame + 1) / frames);
    }
    source.close();
    await output.finalize();
    return new Blob([target.buffer!], { type: 'video/mp4' });
  } catch (error) {
    if (output.state !== 'finalized' && output.state !== 'canceled') await output.cancel();
    throw error;
  }
}
