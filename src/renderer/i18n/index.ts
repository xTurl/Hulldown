import { computed, ref } from 'vue';
import { translator, type Language } from '../../shared/i18n';

const storageKey = 'hd-language';

function storedLanguage(): Language {
  try {
    return localStorage.getItem(storageKey) === 'pl' ? 'pl' : 'en';
  } catch {
    return 'en';
  }
}

const selected = ref<Language>(storedLanguage());
const translate = computed(() => translator(selected.value));
export const locale = computed(() => selected.value === 'pl' ? 'pl-PL' : 'en-US');
export const language = computed({
  get: () => selected.value,
  set(value: Language) {
    if (value !== 'en' && value !== 'pl') return;
    selected.value = value;
    if (typeof document !== 'undefined') document.documentElement.lang = value;
    try {
      localStorage.setItem(storageKey, value);
    } catch {
      // The selected language can still be used for this session.
    }
  },
});

// Translate only UI labels. Keep stored keys, identifiers and imported values unchanged.
export const mapLabel = (name: string) => translate.value.mapName(name);

export function tr(value: string | null | undefined, ...args: (number | string)[]): string {
  return value ? translate.value(value, ...args) : '';
}

export function localizedError(message: string | null | undefined) {
  if (!message || selected.value === 'en') return message ?? '';
  // Public stats errors can include the original server response after the summary.
  const separator = message.indexOf(': ');
  if (separator < 0) return tr(message);
  const title = message.slice(0, separator);
  if (tr(title) === title) return message;
  return tr(title) + ' · ' + tr(message.slice(separator + 2));
}

const forms = {
  day: ['dzień', 'dni', 'dni'],
  'full report': ['pełny raport', 'pełne raporty', 'pełnych raportów'],
  'rated battle': ['ocenioną bitwę', 'ocenione bitwy', 'ocenionych bitew'],
  'Random Battle': ['bitwa losowa', 'bitwy losowe', 'bitew losowych'],
  battle: ['bitwa', 'bitwy', 'bitew'],
  tank: ['czołg', 'czołgi', 'czołgów'],
  report: ['raport', 'raporty', 'raportów'],
  attempt: ['próba', 'próby', 'prób'],
  session: ['sesja', 'sesje', 'sesji'],
  frag: ['zniszczenie', 'zniszczenia', 'zniszczeń'],
  start: ['start', 'starty', 'startów'],
  guide: ['poradnik', 'poradniki', 'poradników'],
};
const plurals = new Intl.PluralRules('pl');
export function noun(n: number, word: keyof typeof forms) {
  if (selected.value === 'en') return word + (n === 1 ? '' : 's');
  const rule = plurals.select(n);
  return forms[word][rule === 'one' ? 0 : rule === 'few' ? 1 : 2];
}

declare module 'vue' {
  interface ComponentCustomProperties {
    $t: typeof tr;
    $error: typeof localizedError;
    $noun: typeof noun;
  }
}
