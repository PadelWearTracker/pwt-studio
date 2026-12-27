/**
 * Frames of a finished video, in pixels. In a Reel or a Short the app covers about 14 % of the top,
 * 35 % of the bottom and 6 % of each side; on YouTube, the bottom bar.
 * These margins are approximate: the platforms move their buttons.
 */
export const videoFormats = {
  vertical: { width: 1080, height: 1920, covered: { top: 14, bottom: 35, side: 6 } },
  landscape: { width: 1920, height: 1080, covered: { top: 0, bottom: 12, side: 0 } },
} as const;
export type VideoFormat = keyof typeof videoFormats;
export type Framing = 'contain' | 'cover';

/** Pixels between the scoreboard and the top and left edges of a landscape video. */
export const edgeMargins = { small: 12, medium: 24, large: 48 } as const;
export type EdgeMargin = keyof typeof edgeMargins;

export const panelWidth = 516;

/** Where the scoreboard sits. In a vertical video it stays against the area the apps leave visible. */
export function boardPlace(format: VideoFormat, margin: EdgeMargin = 'medium') {
  if (format === 'vertical') return { x: 65, y: 270, width: panelWidth };
  return { x: edgeMargins[margin], y: edgeMargins[margin], width: Math.round(panelWidth * .8) };
}

/** Longer finished videos require a streaming destination. */
export const maxBufferedMs = 10 * 60_000;
export const maxFinishedMs = 120 * 60_000;
export type Resolution = 720 | 1080;

export function exportMode(lengthMs: number, canSave: boolean) {
  if (lengthMs <= maxBufferedMs) return 'download';
  return canSave && lengthMs <= maxFinishedMs ? 'disk' : 'trim';
}

export function outputFrame(format: VideoFormat, margin: EdgeMargin, resolution: Resolution) {
  const scale = (n: number) => Math.round(n * resolution / 1080);
  const { width, height } = videoFormats[format];
  const board = boardPlace(format, margin);
  return {
    width: scale(width), height: scale(height),
    board: { x: scale(board.x), y: scale(board.y), width: scale(board.width) },
  };
}
/** Longest YouTube Short. */
export const maxShortMs = 3 * 60_000;

export const formatFor = (width: number, height: number): VideoFormat => height > width ? 'vertical' : 'landscape';

/** Whether the clip leaves bars in this format, so that cropping it is a real choice. */
export function needsFraming(width: number, height: number, format: VideoFormat) {
  const frame = videoFormats[format];
  return Math.abs(width / height / (frame.width / frame.height) - 1) > 0.01;
}

/** Keep the recorded frame rate up to 60, with YouTube's recommended 1080p bitrates. */
export function encodingFor(recordedRate: number, resolution: Resolution = 1080) {
  const bitrate = (recordedRate > 31 ? 12_000_000 : 8_000_000) * (resolution === 720 ? 0.5 : 1);
  return { frameRate: recordedRate > 60 ? 60 : undefined, bitrate };
}
