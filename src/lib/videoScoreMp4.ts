import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, Quality, canEncodeVideo } from 'mediabunny';
import { scoreAt, scoreIndexAtTime, type ClipRange, type VideoScore } from './videoScore';
import { drawBoard, panelHeight, panelWidth, type BoardLabels } from './videoScoreBoard';

const config = { codec: 'avc', quality: new Quality('high'), latencyMode: 'realtime' } as const;

export function canEncodeScoreMp4(scale = 1) {
  return canEncodeVideo('avc', { ...config, width: panelWidth * scale, height: panelHeight * scale }).catch(() => false);
}

export async function renderScoreMp4(match: VideoScore, names: string[], range: ClipRange, labels: BoardLabels, scale = 1) {
  if (!await canEncodeScoreMp4(scale)) throw new Error('unsupported-avc');
  const canvas = document.createElement('canvas');
  canvas.width = panelWidth * scale;
  canvas.height = panelHeight * scale;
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
      drawBoard(canvas, state, names, labels);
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
    return { blob: new Blob([target.buffer], { type: 'video/mp4' }), durationMs: endMs - startMs };
  } catch (error) {
    if (output.state !== 'finalized' && output.state !== 'canceled') await output.cancel();
    throw error;
  }
}
