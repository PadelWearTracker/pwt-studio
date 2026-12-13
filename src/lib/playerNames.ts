export const nameFormats = ['given', 'family', 'full'] as const;
export type NameFormat = typeof nameFormats[number];
export const defaultNameFormat = 'given' satisfies NameFormat;

// Studio accepts one name field, in given-name-first order. Keep the whole
// remainder together so names such as Fernández Ruiz retain both surnames.
export function overlayName(name: string, format: NameFormat) {
  if (format === 'full') return name;
  const parts = /^(\S+)\s+(.+)$/u.exec(name.trim());
  if (!parts) return name;
  const [, given, family] = parts;
  const initial = (part: string) => Array.from(part.normalize('NFC'))[0].toUpperCase() + '.';
  return format === 'given' ? initial(given) + ' ' + family : given + ' ' + initial(family);
}
