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
    case 'blurb':
    case 'style':
      return localize(fact.value, locale);
    case 'built':
      return formatBuiltYear(fact.year, locale);
    case 'battleDate':
      return formatBattleDate(fact, locale);
    case 'belligerents':
    case 'commanders':
      return fact.value.map((item) => localize(item, locale)).join(', ');
    case 'victor':
      if (fact.indecisive || fact.value.length === 0) {
        return locale === 'ru' ? 'Нет явного победителя' : 'No clear winner';
      }
      return fact.value.map((item) => localize(item, locale)).join(', ');
  }
}

function formatBattleYear(year: number, locale: Locale): string {
  if (year < 0) return locale === 'ru' ? `${Math.abs(year)} до н. э.` : `${Math.abs(year)} BC`;
  return String(year);
}

function formatBattleDatePart(
  year: number,
  month: number | undefined,
  day: number | undefined,
  locale: Locale,
): string {
  if (!month) return formatBattleYear(year, locale);
  const absYear = Math.abs(year);
  // Для дат до н. э. Intl подставляет неверный год — собираем день и месяц отдельно
  const date = new Date(Date.UTC(year < 0 ? 2000 : year, month - 1, day ?? 1));
  const dayMonth = new Intl.DateTimeFormat(locale === 'ru' ? 'ru-RU' : 'en-GB', {
    day: day ? 'numeric' : undefined,
    month: 'long',
    timeZone: 'UTC',
  }).format(date);
  if (year < 0) {
    return locale === 'ru' ? `${dayMonth} ${absYear} до н. э.` : `${dayMonth} ${absYear} BC`;
  }
  return `${dayMonth} ${year}`;
}

/** Дата битвы: «18 June 1815», «31 May 1223», «август 216 до н. э.», диапазон через тире. */
export function formatBattleDate(
  fact: Extract<TargetFact, { type: 'battleDate' }>,
  locale: Locale,
): string {
  const start = formatBattleDatePart(fact.year, fact.month, fact.day, locale);
  if (fact.endYear === undefined) return start;
  const end = formatBattleDatePart(fact.endYear, fact.endMonth, fact.endDay, locale);
  return start === end ? start : `${start} — ${end}`;
}

const ROMAN: Array<[number, string]> = [
  [10, 'X'],
  [9, 'IX'],
  [5, 'V'],
  [4, 'IV'],
  [1, 'I'],
];

function toRoman(value: number): string {
  let n = value;
  let out = '';
  for (const [arabic, roman] of ROMAN) {
    while (n >= arabic) {
      out += roman;
      n -= arabic;
    }
  }
  return out || String(value);
}

/** Год постройки и век: «1836 (XIX век)», «3000 BC (XXX century BC)». */
export function formatBuiltYear(year: number, locale: Locale): string {
  const abs = Math.abs(year);
  const century = Math.max(1, Math.ceil(abs / 100));
  const roman = toRoman(century);
  if (year < 0) {
    return locale === 'ru' ? `${abs} до н. э. (${roman} век до н. э.)` : `${abs} BC (${roman} century BC)`;
  }
  return locale === 'ru' ? `${year} (${roman} век)` : `${year} (${roman} century)`;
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
