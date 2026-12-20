// Форматирование типизированных фактов (D34) по языку игрока. Подписи — в i18n пакета content.

import { localize } from './i18n.js';
import type { Locale, TargetFact } from './types.js';

function formatNumber(value: number, locale: Locale): string {
  return new Intl.NumberFormat(locale === 'ru' ? 'ru-RU' : 'en-US', {
    maximumFractionDigits: 0,
  }).format(value);
}

function formatCompactUsd(usd: number, locale: Locale): string {
  const abs = Math.abs(usd);
  if (locale === 'ru') {
    if (abs >= 1_000_000_000) return `${formatNumber(Math.round(usd / 1_000_000_000), locale)} млрд $`;
    if (abs >= 1_000_000) return `${formatNumber(Math.round(usd / 1_000_000), locale)} млн $`;
    return `${formatNumber(Math.round(usd), locale)} $`;
  }
  if (abs >= 1_000_000_000) return `$${(usd / 1_000_000_000).toFixed(abs >= 10_000_000_000 ? 0 : 1)} bn`;
  if (abs >= 1_000_000) return `$${(usd / 1_000_000).toFixed(0)} m`;
  return `$${formatNumber(Math.round(usd), locale)}`;
}

function languageName(lang: string | undefined, locale: Locale): string | null {
  if (!lang) return null;
  try {
    const name = new Intl.DisplayNames([locale === 'ru' ? 'ru' : 'en'], { type: 'language' }).of(lang);
    return name && name !== lang ? name : null;
  } catch {
    return null;
  }
}

/** Значение факта одной строкой. Дата состояния в значение не входит — её показывает отдельная строка источника. */
export function formatFactValue(fact: TargetFact, locale: Locale): string {
  switch (fact.type) {
    case 'country':
      return localize(fact.value, locale);
    case 'population': {
      const n = formatNumber(fact.value, locale);
      return fact.year ? `${n} (${fact.year})` : n;
    }
    case 'nativeName': {
      const lang = languageName(fact.lang, locale);
      return lang ? `${fact.value} (${lang})` : fact.value;
    }
    case 'founded':
    case 'homeTeams':
      return fact.value.map((item) => localize(item, locale)).join(', ');
    case 'netWorth':
      return formatCompactUsd(fact.usd, locale);
    case 'capacity':
      return formatNumber(fact.value, locale);
  }
}

/** Дата оценки состояния для строки «по данным Wikidata, март 2025». */
export function formatFactDate(isoDate: string, locale: Locale): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat(locale === 'ru' ? 'ru-RU' : 'en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}
