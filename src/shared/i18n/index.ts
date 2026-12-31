import { localizedMapName } from '../utils/mapNames';
import translations from './pl.json';

export type Language = 'en' | 'pl';
export type Message = ReturnType<typeof translator>;
const polish: Record<string, string> = translations;

function createTranslator(locale: string) {
  function text(phrase: string, ...args: (string | number | undefined)[]) {
    let output = phrase;
    if (locale === 'pl-PL') {
      const key = phrase.trim();
      if (Object.hasOwn(polish, key)) output = phrase.replace(key, () => polish[key]);
    }
    // Substitute once so values like tank names are never interpreted as copy.
    if (!args.length) return output;
    return output.replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)] ?? ''));
  }
  return Object.assign(text, {
    mapName: (name: string) => localizedMapName(name, locale === 'pl-PL' ? 'pl' : 'en'),
    integer: new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format,
    decimal: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format,
    signed: new Intl.NumberFormat(locale, { maximumFractionDigits: 0, signDisplay: 'exceptZero' }).format,
  });
}

const translators = { en: createTranslator('en-US'), pl: createTranslator('pl-PL') };
export const translator = (language: Language) => translators[language];
