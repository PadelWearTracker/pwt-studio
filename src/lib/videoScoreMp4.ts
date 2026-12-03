import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, Quality, canEncodeVideo } from 'mediabunny';
import { clipEndMs, scoreAt, type VideoScore } from './videoScore';
import { drawBoard, panelHeight, panelWidth, type BoardLabels } from './videoScoreBoard';

const config = { codec: 'avc', quality: new Quality('high'), latencyMode: 'realtime' } as const;

export function canEncodeScoreMp4() {
  return canEncodeVideo('avc', { ...config, width: panelWidth, height: panelHeight }).catch(() => false);
}

/** The MP4 starts with the score after `fromPoint` points (0 = match start); its time 0 is that point. */
export async function renderScoreMp4(match: VideoScore, names: string[], fromPoint: number, labels: BoardLabels) {
  if (!await canEncodeScoreMp4()) throw new Error('unsupported-avc');
  const canvas = document.createElement('canvas');
  canvas.width = panelWidth;
  canvas.height = panelHeight;
  const target = new BufferTarget();
  const output = new Output({ target, format: new Mp4OutputFormat({ fastStart: 'in-memory' }) });
  const source = new CanvasSource(canvas, config);
  output.addVideoTrack(source);
  await output.start();
  try {
    const start = scoreAt(match, fromPoint);
    let at = start.atMs, state = start.state;
    const add = async (until: number) => {
      drawBoard(canvas, state, names, labels);
      await source.add((at - start.atMs) / 1000, (until - at) / 1000, { keyFrame: true });
    };
    for (const point of match.points.slice(fromPoint)) {
      if (point.atMs > at) await add(point.atMs);
      at = point.atMs;
      state = point.scoreAfter;
    }
    await add(clipEndMs(match));
    source.close();
    await output.finalize();
    if (!target.buffer) throw new Error('encoding-failed');
    return { blob: new Blob([target.buffer], { type: 'video/mp4' }), durationMs: clipEndMs(match) - start.atMs };
  } catch (error) {
    if (output.state !== 'finalized' && output.state !== 'canceled') await output.cancel();
    throw error;
  }
}
