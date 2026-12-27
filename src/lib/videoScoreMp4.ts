import {
  ALL_FORMATS, BlobSource, BufferTarget, CanvasSource, Conversion, EncodedPacket, EncodedVideoPacketSource,
  Input, Mp4OutputFormat, Output, Quality, StreamTarget, WebMOutputFormat,
} from 'mediabunny';
import type { BoardStyle } from './boardColors';
import { panelWidth, encodingFor, exportMode, outputFrame, type Resolution, type EdgeMargin, type Framing, type VideoFormat } from './videoFormats';
import { scoreAt, scoreIndexAtTime, type ClipRange, type VideoScore } from './videoScore';
import { drawBoard, panelHeight, tabHeight, type Roster } from './videoScoreBoard';

// Twice the drawing size stays sharp over 4K footage.
const width = panelWidth * 2;
const frameRate = 30;
export type OverlayFormat = 'mp4' | 'webm';
const config = (style: BoardStyle, format: OverlayFormat): VideoEncoderConfig => ({
  codec: format === 'webm' ? 'vp09.00.31.08' : 'avc1.42401f',
  width, height: (panelHeight(style) + (format === 'webm' ? tabHeight : 0)) * 2,
  framerate: frameRate, bitrate: 2_000_000, latencyMode: 'quality',
});

export async function canEncodeScore(style: BoardStyle, format: OverlayFormat) {
  try { return !!(await VideoEncoder.isConfigSupported(config(style, format))).supported; }
  catch { return false; }
}

interface ScoreboardExport {
  /** Match clock for an overlay, clip clock for a finished video. */
  range: ClipRange;
  style: BoardStyle;
  signal: AbortSignal;
  onProgress: (progress: number) => void;
}

// WebM carries opacity as a second VP9 bitstream. Read the canvas once per
// score and put its alpha bytes directly into the full-range luma plane.
function opacityFrame(canvas: HTMLCanvasElement) {
  const { width, height } = canvas;
  const rgba = canvas.getContext('2d')!.getImageData(0, 0, width, height).data;
  const pixels = width * height;
  const mask = new Uint8Array(pixels * 3 / 2);
  for (let i = 0; i < pixels; i++) mask[i] = rgba[i * 4 + 3];
  mask.fill(128, pixels);
  return new VideoFrame(mask, {
    format: 'I420', codedWidth: width, codedHeight: height, timestamp: 0,
    colorSpace: { fullRange: true, matrix: 'bt709', primaries: 'bt709', transfer: 'bt709' },
  });
}

// A still only needs one independently decodable group. Reuse it for longer rallies
// so a full match does not require encoding hundreds of thousands of identical frames.
async function encodeStill(encoder: VideoEncoder, still: VideoFrame, start: number, length: number,
  colors?: { packet: EncodedPacket }[]) {
  try {
    for (let i = 0; i < length; i++) {
      const frame = new VideoFrame(still, { timestamp: Math.round((start + i) * 1e6 / frameRate) });
      try { encoder.encode(frame, { keyFrame: i === 0 || colors?.[i].packet.type === 'key' }); }
      finally { frame.close(); }
    }
    await encoder.flush();
  } finally {
    still.close();
  }
}

export async function renderScoreOverlay(
  match: VideoScore, roster: Roster, format: OverlayFormat,
  { range, style, signal, onProgress }: ScoreboardExport,
) {
  if (!await canEncodeScore(style, format)) throw new Error('unsupported-' + format);
  const canvas = document.createElement('canvas');
  const settings = config(style, format);
  const transparent = format === 'webm';
  canvas.width = settings.width;
  canvas.height = settings.height;
  const target = new BufferTarget();
  if (transparent) canvas.getContext('2d', { willReadFrequently: true });
  const output = new Output({ target, format: transparent ? new WebMOutputFormat() : new Mp4OutputFormat({ fastStart: 'in-memory' }) });
  const source = new EncodedVideoPacketSource(transparent ? 'vp9' : 'avc');
  output.addVideoTrack(source, { frameRate, canBeTransparent: transparent });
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
      drawBoard(canvas, scoreAt(match, i).state, roster, match.matchFormat, style, format);
      const length = Math.min(until - frame, 3 * frameRate);
      group.length = 0;
      await encodeStill(encoder, new VideoFrame(canvas, { timestamp: 0 }), frame, length);
      signal.throwIfAborted();
      if (group.length !== length || group[0].packet.type !== 'key') throw new Error('encoding-failed');
      if (transparent) {
        // Force matching seek points for the alpha plane, including any extra
        // key frames requested by the color encoder.
        await encodeStill(encoder, opacityFrame(canvas), frame, length, group);
        signal.throwIfAborted();
        if (group.length !== length * 2) throw new Error('encoding-failed');
        for (let j = 0; j < length; j++) {
          const color = group[j], mask = group[j + length].packet;
          if (mask.timestamp !== color.packet.timestamp || (color.packet.type === 'key' && mask.type !== 'key')) {
            throw new Error('encoding-failed');
          }
          color.packet = color.packet.clone({ sideData: { alpha: mask.data } });
        }
      }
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
    return new Blob([target.buffer], { type: 'video/' + format });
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
export async function renderFinishedMp4(match: VideoScore, roster: Roster, options: FinishedVideo) {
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
          if (index !== drawn) drawBoard(board, scoreAt(match, drawn = index).state, roster, match.matchFormat, style);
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
