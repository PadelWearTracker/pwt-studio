/** The match is carried by the fragment, which Studio removes from the address bar on import. */
export async function readScoreLink(fragment: string) {
  const prefix = '#score-v1=';
  const encoded = fragment.slice(prefix.length);
  if (!fragment.startsWith(prefix) || encoded.length > 12000 || !/^[A-Za-z0-9_-]+$/.test(encoded)) {
    throw new Error('invalid-score-link');
  }
  const bytes = Uint8Array.from(atob(encoded.replaceAll('-', '+').replaceAll('_', '/')), char => char.charCodeAt(0));
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return text + decoder.decode();
      size += value.byteLength;
      if (size > 8 * 1024 * 1024) throw new Error('invalid-score-link');
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel();
  }
}
