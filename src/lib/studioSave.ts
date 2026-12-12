/** A long export must never fall back to buffering the whole file. */
type SavePicker = (options: {
  suggestedName: string;
  types: { description: string; accept: Record<string, string[]> }[];
}) => Promise<FileSystemFileHandle>;

export function localSavePicker(): SavePicker | undefined {
  const picker = (window as Window & { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  const mobile = (navigator as Navigator & { userAgentData?: { mobile: boolean } }).userAgentData?.mobile
    || /Android|iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return !mobile && window.isSecureContext && typeof picker === 'function' ? picker.bind(window) : undefined;
}

export async function pickDestination(picker: SavePicker, name: string, original: File) {
  const destination = await picker({
    suggestedName: name + '.mp4',
    types: [{ description: 'MP4', accept: { 'video/mp4': ['.mp4'] } }],
  });
  // File inputs do not expose a handle for isSameEntry. Do not risk replacing the source.
  if (destination.name.toLowerCase() === original.name.toLowerCase()) throw new Error('same-name');
  return destination;
}
