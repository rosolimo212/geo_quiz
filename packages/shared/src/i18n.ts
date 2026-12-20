// Утилиты локализации с безопасным fallback на английский (D16).

import type { Locale, LocalizedText, Target } from './types.js';

export function localize(text: LocalizedText | undefined, locale: Locale): string {
  if (!text) return '';
  if (locale === 'ru' && text.ru && text.ru.trim().length > 0) {
    return text.ru;
  }
  return text.en;
}

export function targetName(target: Pick<Target, 'name'>, locale: Locale): string {
  return localize(target.name, locale);
}

export function targetHint(target: Pick<Target, 'hint' | 'countryName'>, locale: Locale): string {
  if (target.hint) return localize(target.hint, locale);
  return localize(target.countryName, locale);
}
