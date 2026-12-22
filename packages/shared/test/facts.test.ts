// Форматирование фактов карточки (D34) и разбор строк кэша Wikidata.

import { describe, expect, it } from 'vitest';
import { factsFromRow, formatFactDate, formatFactValue } from '../src/index.js';

describe('formatFactValue', () => {
  it('форматирует числа, состояние и списки по языку', () => {
    expect(formatFactValue({ type: 'population', value: 1234567, year: 2021 }, 'ru')).toMatch(/1.234.567 \(2021\)/);
    expect(formatFactValue({ type: 'population', value: 1234567 }, 'en')).toBe('1,234,567');
    expect(formatFactValue({ type: 'netWorth', usd: 245_000_000_000 }, 'en')).toBe('$245 bn');
    expect(formatFactValue({ type: 'netWorth', usd: 245_000_000_000 }, 'ru')).toBe('245 млрд $');
    expect(formatFactValue({ type: 'capacity', value: 60272 }, 'en')).toBe('60,272');
    expect(
      formatFactValue(
        { type: 'homeTeams', value: [{ en: 'Inter Milan', ru: 'Интер' }, { en: 'AC Milan', ru: 'Милан' }] },
        'ru',
      ),
    ).toBe('Интер, Милан');
  });

  it('дата оценки — месяц и год', () => {
    expect(formatFactDate('2025-03-01', 'en')).toMatch(/March 2025/);
    expect(formatFactDate('2025-03-01', 'ru')).toMatch(/2025/);
  });

  it('год постройки показывает век', () => {
    expect(formatFactValue({ type: 'built', year: 1836 }, 'ru')).toBe('1836 (XIX век)');
    expect(formatFactValue({ type: 'built', year: 1836 }, 'en')).toBe('1836 (XIX century)');
    expect(formatFactValue({ type: 'built', year: -3000 }, 'en')).toBe('3000 BC (XXX century BC)');
    expect(
      formatFactValue({ type: 'blurb', value: { en: 'triumphal arch in Paris', ru: 'триумфальная арка в Париже' } }, 'ru'),
    ).toBe('триумфальная арка в Париже');
  });

  it('дата битвы, стороны и победитель форматируются по языку, в том числе до н. э.', () => {
    expect(formatFactValue({ type: 'battleDate', year: 1815, month: 6, day: 18 }, 'en')).toMatch(/18 June 1815/);
    expect(formatFactValue({ type: 'battleDate', year: 1815, month: 6, day: 18 }, 'ru')).toMatch(/1815/);
    expect(formatFactValue({ type: 'battleDate', year: -490 }, 'en')).toBe('490 BC');
    expect(formatFactValue({ type: 'battleDate', year: -490 }, 'ru')).toBe('490 до н. э.');
    expect(
      formatFactValue(
        { type: 'belligerents', value: [{ en: 'Mongol Empire', ru: 'Монгольская империя' }, { en: "Rus' principalities", ru: 'Русские княжества' }] },
        'ru',
      ),
    ).toBe('Монгольская империя, Русские княжества');
    expect(formatFactValue({ type: 'victor', value: [], indecisive: true }, 'ru')).toBe('Нет явного победителя');
    expect(formatFactValue({ type: 'victor', value: [], indecisive: true }, 'en')).toBe('No clear winner');
  });
});

describe('factsFromRow', () => {
  it('собирает факты из необязательных переменных кэша и пропускает пустые', () => {
    const facts = factsFromRow({
      population: '8908081',
      populationYear: '2023',
      nativeNames: 'Москва@ru|Moscow@en',
      netWorth: '1000000000',
      netWorthDate: '2024-06-01T00:00:00Z',
      homeTeams:
        'Inter Milan¦Интер|AC Milan¦Милан|Italy national football team¦сборная Италии|Borussia Dortmund II¦Боруссия II|Arsenal W.F.C.¦Арсенал',
      capacity: '75817',
      descEn: 'triumphal arch in Paris',
      descRu: 'триумфальная арка в Париже',
      styleEn: 'Neoclassical architecture',
      styleRu: 'архитектура неоклассицизма',
      builtYear: '1836',
    });
    expect(facts).toEqual([
      { type: 'population', value: 8908081, year: 2023 },
      { type: 'nativeName', value: 'Москва', lang: 'ru' },
      { type: 'nativeName', value: 'Moscow', lang: 'en' },
      { type: 'netWorth', usd: 1000000000, date: '2024-06-01' },
      {
        type: 'homeTeams',
        value: [
          { en: 'Inter Milan', ru: 'Интер' },
          { en: 'AC Milan', ru: 'Милан' },
        ],
      },
      { type: 'capacity', value: 75817 },
      { type: 'blurb', value: { en: 'triumphal arch in Paris', ru: 'триумфальная арка в Париже' } },
      { type: 'style', value: { en: 'Neoclassical architecture', ru: 'архитектура неоклассицизма' } },
      { type: 'built', year: 1836 },
    ]);
    expect(factsFromRow({})).toEqual([]);
  });

  it('собирает дату битвы, стороны, полководцев и победителя из кэша', () => {
    expect(
      factsFromRow({
        battleYear: '1223',
        battleMonth: '5',
        battleDay: '31',
        belligerents: 'Mongol Empire¦Монгольская империя|Rus\' principalities¦Русские княжества',
        commanders: 'Jebe¦Джэбэ|Subutai¦Субэдэй',
        victor: 'Mongol Empire¦Монгольская империя',
      }),
    ).toEqual([
      { type: 'battleDate', year: 1223, month: 5, day: 31 },
      {
        type: 'belligerents',
        value: [
          { en: 'Mongol Empire', ru: 'Монгольская империя' },
          { en: "Rus' principalities", ru: 'Русские княжества' },
        ],
      },
      {
        type: 'commanders',
        value: [
          { en: 'Jebe', ru: 'Джэбэ' },
          { en: 'Subutai', ru: 'Субэдэй' },
        ],
      },
      { type: 'victor', value: [{ en: 'Mongol Empire', ru: 'Монгольская империя' }] },
    ]);
    expect(factsFromRow({ battleYear: '-490', victorNone: '1' })).toEqual([
      { type: 'battleDate', year: -490 },
      { type: 'victor', value: [], indecisive: true },
    ]);
  });
});
