import de from './locales/de.json';
import en from './locales/en.json';
import es from './locales/es.json';
import fr from './locales/fr.json';
import it from './locales/it.json';
import pt from './locales/pt-PT.json';

export const languages = ['en', 'fr', 'de', 'es', 'it', 'pt-PT'] as const;
export type Language = (typeof languages)[number];
type Key = keyof typeof en;
const catalogs = { en, fr, de, es, it, 'pt-PT': pt } satisfies Record<Language, Record<Key, string>>;
export const languageNames: Record<Language, string> = {
  en: 'English', fr: 'Français', de: 'Deutsch', es: 'Español', it: 'Italiano', 'pt-PT': 'Português',
};

export function message(language: Language, key: Key, ...values: string[]): string {
  return catalogs[language][key].replace(/\{(\d+)\}/g, (_, index) => {
    const value = values[Number(index)];
    if (value === undefined) throw new Error(`Missing argument ${index} in ${language} message ${key}`);
    return value;
  });
}
