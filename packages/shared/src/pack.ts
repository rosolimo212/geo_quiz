// Паки уровней (D24, D25): схема YAML-файла `packages/content/packs/<id>.yaml`
// и чистая функция компиляции «пак + кэш строк Wikidata → RoundConfig + Target[]».
// Здесь нет I/O: сеть и файлы — только в скриптах пакета @geo/content.

import { z } from 'zod';
import { isPointInRegion } from './regions.js';
import {
  DifficultySchema,
  GeoPointSchema,
  MapRegionIdSchema,
  QidSchema,
  ScoringParamsSchema,
  TargetKindSchema,
  TargetFactSchema,
  TargetSchema,
  TargetTierSchema,
} from './schemas.js';
import type { LocalizedText, RoundConfig, Target, TargetFact, TargetTier } from './types.js';

function stripCountryPart(text: string | undefined, country: string | undefined): string | undefined {
  if (!text?.trim()) return undefined;
  const value = text.trim();
  const countryName = country?.trim();
  if (!countryName) return value;
  if (value.toLowerCase() === countryName.toLowerCase()) return undefined;
  const suffix = `, ${countryName}`;
  if (value.toLowerCase().endsWith(suffix.toLowerCase())) {
    const city = value.slice(0, value.length - suffix.length).trim();
    return city.length > 0 ? city : undefined;
  }
  return value;
}

/** Убирает страну из подсказки: «Афины, Греция» → «Афины», «Швейцария» → пусто (D40). */
export function stripCountryFromHint(
  hint: LocalizedText | undefined,
  countryName: LocalizedText,
): LocalizedText | undefined {
  if (!hint) return undefined;
  const en = stripCountryPart(hint.en, countryName.en);
  if (!en) return undefined;
  const ru = stripCountryPart(hint.ru, countryName.ru ?? countryName.en);
  return ru ? { en, ru } : { en };
}

// Короткое имя (slug): строчные латинские буквы, цифры и дефисы — `capitals`, `europe-landmarks`
export const PackIdSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'pack id must be a slug like "europe-landmarks"');

// Текст, который видит игрок: обязательно и по-английски, и по-русски
export const BilingualTextSchema = z
  .object({
    en: z.string().trim().min(1, 'en text is required'),
    ru: z.string().trim().min(1, 'ru text is required'),
  })
  .strict();

// Частичная правка текста в overrides: можно поправить только en или только ru
export const PartialBilingualTextSchema = z
  .object({
    en: z.string().trim().min(1).optional(),
    ru: z.string().trim().min(1).optional(),
  })
  .strict()
  .refine((t) => t.en !== undefined || t.ru !== undefined, {
    message: 'override text needs at least en or ru',
  });

// Код страны ISO 3166-1 alpha-2 (в YAML писать в кавычках: "NO", "NA")
export const CountryCodeSchema = z.string().regex(/^[A-Z]{2,3}$/, 'expected ISO country code like "RU"');

// Ключ правки: QID объекта Wikidata (`Q649`) или итоговый id цели (`cap-ru`)
export const PackOverrideKeySchema = z
  .string()
  .regex(/^(?:Q[1-9]\d*|[a-z0-9][a-z0-9-]*)$/, 'override key must be a QID (Q649) or a target id (cap-ru)');

/**
 * Соглашение о переменных SPARQL-запроса пака (одинаково для любых тем).
 * Каждая строка результата = один кандидат в цели. Лишние переменные допускаются и игнорируются.
 *
 * Обязательные:
 *   ?item        — объект Wikidata, о котором вопрос (столица, достопримечательность, клуб, человек)
 *   ?nameEn ?nameRu — то, что спрашиваем (Target.name): «Paris» / «Париж», «Arsenal» / «Арсенал»
 *   ?lat ?lon    — координаты правильного ответа в градусах
 *                  (вместо них можно вернуть ?coord из wdt:P625 — скрипт выгрузки сам разберёт WKT)
 *   ?countryCode — ISO 3166-1 alpha-2 страны, где находится точка ответа
 *   ?countryEn ?countryRu — название этой страны (Target.countryName)
 *   ?sitelinks   — число языковых статей Википедии об ?item (wikibase:sitelinks), прокси известности
 * Необязательные:
 *   ?placeEn ?placeRu — подпись точки ответа, если она отличается от name
 *                       (стадион клуба, город рождения человека) → Target.place
 *   ?hintEn ?hintRu   — дополнительная подсказка к вопросу → Target.hint
 *                       (если нет — игра подсказывает названием страны)
 *   ?continent        — континент (англ. слово: Europe, Asia, Africa, North America, South America, Oceania)
 * Факты для карточки (D34), все необязательные:
 *   ?population ?populationYear — население и год
 *   ?nativeNames — «название@язык|название@язык» (P1705)
 *   ?founded — «en¦ru|en¦ru» организаций, которые основал человек
 *   ?netWorth ?netWorthDate — состояние в USD и дата
 *   ?homeTeams — «en¦ru|en¦ru» команд стадиона
 *   ?capacity — вместимость
 *   ?descEn ?descRu — короткое описание Wikidata (schema:description)
 *   ?styleEn ?styleRu — архитектурный стиль (P149)
 *   ?builtYear — год постройки (P571), может быть отрицательным (до н. э.)
 *   ?battleYear ?battleMonth ?battleDay — дата битвы (исторический год, до н. э. отрицательный)
 *   ?battleEndYear ?battleEndMonth ?battleEndDay — дата окончания, если битва длилась дольше дня
 *   ?belligerents ?commanders ?victor — «en¦ru|en¦ru»
 *   ?victorNone — «1», если явного победителя нет
 * Страна в карточку добавляется из ?countryEn/?countryRu, отдельная переменная не нужна.
 */
export const PACK_SPARQL_REQUIRED_VARS = [
  'item',
  'nameEn',
  'nameRu',
  'lat',
  'lon',
  'countryCode',
  'countryEn',
  'countryRu',
  'sitelinks',
] as const;

export const PACK_SPARQL_OPTIONAL_VARS = [
  'placeEn',
  'placeRu',
  'hintEn',
  'hintRu',
  'continent',
  'population',
  'populationYear',
  'nativeNames',
  'founded',
  'netWorth',
  'netWorthDate',
  'homeTeams',
  'capacity',
  'descEn',
  'descRu',
  'styleEn',
  'styleRu',
  'builtYear',
  'battleYear',
  'battleMonth',
  'battleDay',
  'battleEndYear',
  'battleEndMonth',
  'battleEndDay',
  'belligerents',
  'commanders',
  'victor',
  'victorNone',
] as const;

// Строка кэша Wikidata после нормализации скриптом выгрузки: все значения — строки,
// ссылки на сущности сокращены до QID, ?coord разобран в lat/lon
export type WikidataRow = Record<string, string>;

export const WikidataCacheSchema = z.object({
  packId: PackIdSchema,
  fetchedAt: z.string().min(1),
  queryHash: z.string().min(1),
  rows: z.array(z.record(z.string())),
});

export type WikidataCache = z.infer<typeof WikidataCacheSchema>;

// Источник «готовый SPARQL-запрос»: переменные — по соглашению выше
export const PackSourceSparqlSchema = z
  .object({
    type: z.literal('wikidata-sparql'),
    // Текст запроса к https://query.wikidata.org (выполняется только скриптом fetch:wikidata)
    query: z.string().min(20),
    // На какой момент отражают данные (например «рейтинг на дату выгрузки», «сезон 2025/26»)
    snapshot: z.string().min(1).optional(),
  })
  .strict();

// Источник «список объектов»: запрос строится автоматически по QID (см. buildPackQuery)
export const PackSourceItemsSchema = z
  .object({
    type: z.literal('wikidata-items'),
    items: z
      .array(
        z
          .object({
            // QID объекта, о котором вопрос
            qid: QidSchema,
            // Свободная пометка для человека (в игру не попадает)
            note: z.string().optional(),
          })
          .strict(),
      )
      .min(1),
    // Свойство, ведущее к точке ответа, если она не у самого объекта:
    // P19 — место рождения, P115 — домашний стадион. Без него берутся координаты (P625) объекта.
    placeProperty: z
      .string()
      .regex(/^P[1-9]\d*$/, 'expected Wikidata property like P19')
      .optional(),
    snapshot: z.string().min(1).optional(),
  })
  .strict();

export const PackSourceSchema = z.discriminatedUnion('type', [
  PackSourceSparqlSchema,
  PackSourceItemsSchema,
]);

// Правка одного объекта поверх Wikidata (ключ — QID или id цели). Всё необязательно.
export const PackOverrideSchema = z
  .object({
    // Ручная сложность 1 | 2 | 3 — важнее порогов sitelinks
    tier: TargetTierSchema.optional(),
    // Что спрашиваем
    name: PartialBilingualTextSchema.optional(),
    // Подсказка к вопросу
    hint: PartialBilingualTextSchema.optional(),
    // Подпись точки ответа
    place: PartialBilingualTextSchema.optional(),
    // Исправленные координаты ответа
    point: GeoPointSchema.optional(),
    // Код страны (id цели при этом не меняется)
    countryCode: CountryCodeSchema.optional(),
    // Название страны
    countryName: PartialBilingualTextSchema.optional(),
    continent: z.string().min(1).optional(),
    // Разрешить точке лежать вне маски суши 1:110m (крошечные острова)
    allowOcean: z.boolean().optional(),
    // Факты того же типа заменяют факты из Wikidata; остальные сохраняются
    facts: z.array(TargetFactSchema).optional(),
    // Почему правка сделана — обязательно пишите человеку-читателю
    note: z.string().optional(),
  })
  .strict();

// Ручная цель без Wikidata (или с Wikidata, но собранная вручную)
export const PackAddTargetSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'target id: lowercase slug'),
    kind: TargetKindSchema.optional(),
    name: BilingualTextSchema,
    hint: BilingualTextSchema.optional(),
    place: BilingualTextSchema.optional(),
    point: GeoPointSchema,
    tier: TargetTierSchema,
    countryCode: CountryCodeSchema,
    countryName: BilingualTextSchema,
    continent: z.string().min(1).optional(),
    qid: QidSchema.optional(),
    sitelinks: z.number().int().nonnegative().optional(),
    allowOcean: z.boolean().optional(),
    facts: z.array(TargetFactSchema).optional(),
    // Откуда взяты данные (ссылка/источник с открытой лицензией) — обязательно
    source: z.string().min(3),
  })
  .strict();

export const PackConfigSchema = z
  .object({
    // Короткое имя уровня = имя файла без .yaml; попадает в лидерборд (configId)
    id: PackIdSchema,
    // Название темы в меню
    title: BilingualTextSchema,
    // Описание темы в меню
    description: BilingualTextSchema,
    // Текст задания над вопросом: «Find the capital» / «Найдите столицу»
    task: BilingualTextSchema,
    // Что за цели: capital | city | landmark | stadium | birthplace | battle
    kind: TargetKindSchema,
    // Рамка карты: world | europe | uefa | uk | usa | russia (см. regions.ts)
    region: MapRegionIdSchema.default('world'),
    // Стартовая сложность темы в меню: easy | normal | hard
    difficulty: DifficultySchema.default('normal'),
    // Параметры раунда
    round: z
      .object({
        questionCount: z.number().int().min(1).max(100),
        timeLimitMs: z.number().int().min(1000).max(60000),
        pauseBetweenQuestionsMs: z.number().int().min(0).max(15000).optional(),
        order: z.enum(['random', 'fixed']).default('random'),
      })
      .strict(),
    // Формула очков (AGENTS.md, раздел 4)
    scoring: ScoringParamsSchema,
    // true — все точки могут лежать вне маски суши 1:110m (например, морские объекты)
    allowOcean: z.boolean().default(false),
    // false — в вопросе нет страны, если у цели нет своей подсказки (стадионы, D38)
    countryHint: z.boolean().default(true),
    // false — в вопросе нет подсказки вообще: ни города, ни страны (достопримечательности, D45)
    placeHint: z.boolean().default(true),
    // Откуда берутся факты
    source: PackSourceSchema,
    // Как строится id цели: prefix + qid (q649) или prefix + countryCode (ru).
    // По умолчанию: prefix = "<id пака>-", from = qid. Менять нельзя — сломается лидерборд.
    ids: z
      .object({
        prefix: z.string().regex(/^[a-z0-9-]*$/),
        from: z.enum(['qid', 'countryCode']),
      })
      .strict()
      .optional(),
    // Стартовая сложность целей по числу статей Википедии об объекте:
    // sitelinks >= tier1Min → tier 1 (известные, режим easy); >= tier2Min → tier 2; иначе tier 3
    tiers: z
      .object({
        by: z.literal('sitelinks'),
        tier1Min: z.number().int().nonnegative(),
        tier2Min: z.number().int().nonnegative(),
      })
      .strict()
      .refine((t) => t.tier1Min > t.tier2Min, { message: 'tier1Min must be greater than tier2Min' }),
    // Ручные правки по QID или id цели
    overrides: z.record(PackOverrideKeySchema, PackOverrideSchema).default({}),
    // Исключённые объекты Wikidata (с причиной): спорные, дубли, лишние столицы
    exclude: z
      .array(z.object({ qid: QidSchema, reason: z.string().min(3) }).strict())
      .default([]),
    // Ручные цели, которых нет в Wikidata или которые проще описать руками
    add: z.array(PackAddTargetSchema).default([]),
  })
  .strict();

export type PackConfig = z.infer<typeof PackConfigSchema>;
export type PackConfigInput = z.input<typeof PackConfigSchema>;
export type PackOverride = z.infer<typeof PackOverrideSchema>;

export interface CompiledPack {
  config: RoundConfig;
  targets: Target[];
  warnings: string[];
  // id целей, которым разрешено лежать вне маски суши 1:110m
  allowOceanIds: string[];
}

export class PackCompileError extends Error {
  readonly packId: string;
  readonly problems: string[];

  constructor(packId: string, problems: string[]) {
    super(`Pack "${packId}" has ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`);
    this.name = 'PackCompileError';
    this.packId = packId;
    this.problems = problems;
  }
}

/**
 * Итоговый текст SPARQL-запроса пака (для wikidata-items строится из списка QID).
 */
export function buildPackQuery(pack: PackConfig): string {
  if (pack.source.type === 'wikidata-sparql') {
    return pack.source.query.trim();
  }
  const values = pack.source.items.map((i) => `wd:${i.qid}`).join(' ');
  const prop = pack.source.placeProperty;
  const placeBlock = prop
    ? [
        `  ?item wdt:${prop} ?place .`,
        '  ?place wdt:P625 ?coord .',
        '  OPTIONAL { ?place wdt:P17 ?country . }',
        '  OPTIONAL { ?place rdfs:label ?placeEn . FILTER(LANG(?placeEn) = "en") }',
        '  OPTIONAL { ?place rdfs:label ?placeRu . FILTER(LANG(?placeRu) = "ru") }',
      ]
    : ['  ?item wdt:P625 ?coord .', '  OPTIONAL { ?item wdt:P17 ?country . }'];
  return [
    'SELECT ?item ?nameEn ?nameRu ?coord ?countryCode ?countryEn ?countryRu ?sitelinks' +
      (prop ? ' ?placeEn ?placeRu' : '') +
      ' WHERE {',
    `  VALUES ?item { ${values} }`,
    '  ?item wikibase:sitelinks ?sitelinks .',
    ...placeBlock,
    '  OPTIONAL { ?country wdt:P297 ?countryCode . }',
    '  OPTIONAL { ?item rdfs:label ?nameEn . FILTER(LANG(?nameEn) = "en") }',
    '  OPTIONAL { ?item rdfs:label ?nameRu . FILTER(LANG(?nameRu) = "ru") }',
    '  OPTIONAL { ?country rdfs:label ?countryEn . FILTER(LANG(?countryEn) = "en") }',
    '  OPTIONAL { ?country rdfs:label ?countryRu . FILTER(LANG(?countryRu) = "ru") }',
    '}',
  ].join('\n');
}

export function tierFromSitelinks(sitelinks: number, tiers: PackConfig['tiers']): TargetTier {
  if (sitelinks >= tiers.tier1Min) return 1;
  if (sitelinks >= tiers.tier2Min) return 2;
  return 3;
}

function packIds(pack: PackConfig): { prefix: string; from: 'qid' | 'countryCode' } {
  return pack.ids ?? { prefix: `${pack.id}-`, from: 'qid' };
}

function textFromRow(row: WikidataRow, base: string): LocalizedText | undefined {
  const en = row[`${base}En`]?.trim();
  const ru = row[`${base}Ru`]?.trim();
  if (!en && !ru) return undefined;
  // en может отсутствовать в Wikidata — тогда ошибку поймает проверка ниже
  return ru ? { en: en ?? '', ru } : { en: en ?? '' };
}

function mergeText(
  base: LocalizedText | undefined,
  patch: { en?: string; ru?: string } | undefined,
): LocalizedText | undefined {
  if (!patch) return base;
  const en = patch.en ?? base?.en ?? '';
  const ru = patch.ru ?? base?.ru;
  return ru ? { en, ru } : { en };
}

function roundCoord(value: number): number {
  return Number(value.toFixed(6));
}

// «en¦ru|en¦ru» → список двуязычных названий. Без русского берём английское, иначе карточка не соберётся.
function parseBilingualList(raw: string | undefined): LocalizedText[] {
  if (!raw?.trim()) return [];
  const items: LocalizedText[] = [];
  const seen = new Set<string>();
  for (const part of raw.split('|')) {
    const [enRaw, ruRaw] = part.split('¦');
    const en = (enRaw ?? '').trim();
    if (!en || seen.has(en.toLowerCase())) continue;
    seen.add(en.toLowerCase());
    const ru = (ruRaw ?? '').trim() || en;
    items.push({ en, ru });
  }
  return items;
}

// Сборные, резерв, академии и женские команды в карточке стадиона только шумят (D34).
function isSecondaryHomeTeam(team: LocalizedText): boolean {
  const blob = `${team.en} ${team.ru ?? ''}`;
  if (/national|сборн/i.test(blob)) return true;
  if (/\b(?:II|III|IV)\b/.test(team.en)) return true;
  if (/\sB$/i.test(team.en)) return true;
  if (/development squad|academy|reserves?/i.test(team.en)) return true;
  if (/\bW\.?\s*F\.?\s*C\.?\b|women/i.test(team.en)) return true;
  return false;
}

// Один клуб иногда записан дважды (AEP Paphos / Pafos FC) — оставляем первую запись с тем же ru/en.
function dedupeHomeTeams(teams: LocalizedText[]): LocalizedText[] {
  const seen = new Set<string>();
  const out: LocalizedText[] = [];
  for (const team of teams) {
    const keys = [team.en.toLowerCase(), (team.ru ?? team.en).toLowerCase()];
    if (keys.some((k) => seen.has(k))) continue;
    for (const k of keys) seen.add(k);
    out.push(team);
  }
  return out;
}

function parsePositive(raw: string | undefined): number | null {
  if (!raw) return null;
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Факты из строки кэша Wikidata. Страна добавляется отдельно из уже собранной цели. */
export function factsFromRow(row: WikidataRow): TargetFact[] {
  const facts: TargetFact[] = [];
  const population = parsePositive(row.population);
  if (population) {
    const year = row.populationYear ? Number.parseInt(row.populationYear, 10) : Number.NaN;
    facts.push(
      Number.isFinite(year) && year >= 1000 && year <= 2100
        ? { type: 'population', value: Math.round(population), year }
        : { type: 'population', value: Math.round(population) },
    );
  }
  if (row.nativeNames?.trim()) {
    const seen = new Set<string>();
    for (const part of row.nativeNames.split('|')) {
      const at = part.lastIndexOf('@');
      const value = (at >= 0 ? part.slice(0, at) : part).trim();
      const lang = at >= 0 ? part.slice(at + 1).trim() : '';
      if (!value || seen.has(value)) continue;
      seen.add(value);
      facts.push(lang ? { type: 'nativeName', value, lang } : { type: 'nativeName', value });
    }
  }
  const founded = parseBilingualList(row.founded);
  if (founded.length > 0) facts.push({ type: 'founded', value: founded });
  const usd = parsePositive(row.netWorth);
  if (usd) {
    const date = row.netWorthDate?.slice(0, 10);
    facts.push(
      date && /^\d{4}-\d{2}-\d{2}$/.test(date)
        ? { type: 'netWorth', usd, date }
        : { type: 'netWorth', usd },
    );
  }
  const homeTeams = dedupeHomeTeams(parseBilingualList(row.homeTeams).filter((team) => !isSecondaryHomeTeam(team)));
  if (homeTeams.length > 0) facts.push({ type: 'homeTeams', value: homeTeams });
  const capacity = parsePositive(row.capacity);
  if (capacity) facts.push({ type: 'capacity', value: Math.round(capacity) });
  const descEn = row.descEn?.trim();
  if (descEn) {
    const descRu = row.descRu?.trim();
    facts.push(descRu ? { type: 'blurb', value: { en: descEn, ru: descRu } } : { type: 'blurb', value: { en: descEn } });
  }
  const styleEn = row.styleEn?.trim();
  if (styleEn) {
    const styleRu = row.styleRu?.trim();
    facts.push(styleRu ? { type: 'style', value: { en: styleEn, ru: styleRu } } : { type: 'style', value: { en: styleEn } });
  }
  if (row.builtYear?.trim()) {
    const year = Number.parseInt(row.builtYear, 10);
    if (Number.isFinite(year) && year !== 0 && year >= -10000 && year <= 2100) {
      facts.push({ type: 'built', year });
    }
  }
  const battleDate = parseBattleDate(row);
  if (battleDate) facts.push(battleDate);
  const belligerents = parseBilingualList(row.belligerents);
  if (belligerents.length > 0) facts.push({ type: 'belligerents', value: belligerents });
  const commanders = parseBilingualList(row.commanders);
  if (commanders.length > 0) facts.push({ type: 'commanders', value: commanders });
  const victors = parseBilingualList(row.victor);
  if (row.victorNone === '1') {
    facts.push({ type: 'victor', value: [], indecisive: true });
  } else if (victors.length > 0) {
    facts.push({ type: 'victor', value: victors });
  }
  return facts;
}

function parseBattleYear(raw: string | undefined): number | null {
  if (!raw?.trim()) return null;
  const year = Number.parseInt(raw, 10);
  return Number.isFinite(year) && year !== 0 && year >= -10000 && year <= 2100 ? year : null;
}

function parseBattleMonth(raw: string | undefined): number | undefined {
  if (!raw?.trim()) return undefined;
  const month = Number.parseInt(raw, 10);
  return Number.isFinite(month) && month >= 1 && month <= 12 ? month : undefined;
}

function parseBattleDay(raw: string | undefined): number | undefined {
  if (!raw?.trim()) return undefined;
  const day = Number.parseInt(raw, 10);
  return Number.isFinite(day) && day >= 1 && day <= 31 ? day : undefined;
}

function parseBattleDate(row: WikidataRow): TargetFact | null {
  const year = parseBattleYear(row.battleYear);
  if (year === null) return null;
  const month = parseBattleMonth(row.battleMonth);
  const day = month ? parseBattleDay(row.battleDay) : undefined;
  const endYear = parseBattleYear(row.battleEndYear) ?? undefined;
  const endMonth = endYear ? parseBattleMonth(row.battleEndMonth) : undefined;
  const endDay = endMonth ? parseBattleDay(row.battleEndDay) : undefined;
  return {
    type: 'battleDate',
    year,
    ...(month ? { month } : {}),
    ...(day ? { day } : {}),
    ...(endYear ? { endYear } : {}),
    ...(endMonth ? { endMonth } : {}),
    ...(endDay ? { endDay } : {}),
  };
}

function withCountryFact(facts: TargetFact[], countryName: LocalizedText): TargetFact[] {
  if (!countryName.en.trim()) return facts;
  const rest = facts.filter((f) => f.type !== 'country');
  return [{ type: 'country', value: countryName }, ...rest];
}

const FACT_ORDER: TargetFact['type'][] = [
  'blurb',
  'battleDate',
  'belligerents',
  'commanders',
  'victor',
  'country',
  'nativeName',
  'population',
  'style',
  'built',
  'founded',
  'netWorth',
  'homeTeams',
  'capacity',
];

// Природный объект: P571 часто дата парка или заповедника, а не «постройка» (D37)
const NATURAL_LANDMARK_RE =
  /\b(mountains?|volcano(?:es)?|lakes?|cliffs?|fjords?|geysers?|rock formation|national park)\b|гора|горы|горный массив|вулкан|озеро|озёра|утёс|утесы|фьорд|гейзер|национальный парк|базальтовое образование/i;

function factSortKey(type: TargetFact['type']): number {
  const index = FACT_ORDER.indexOf(type);
  return index === -1 ? FACT_ORDER.length : index;
}

function orderFacts(facts: TargetFact[]): TargetFact[] {
  return [...facts].sort((a, b) => factSortKey(a.type) - factSortKey(b.type));
}

function sanitizeLandmarkFacts(facts: TargetFact[]): TargetFact[] {
  const blurb = facts.find((fact) => fact.type === 'blurb');
  const blurbText =
    blurb && blurb.type === 'blurb' ? `${blurb.value.en} ${blurb.value.ru ?? ''}` : '';
  const natural = NATURAL_LANDMARK_RE.test(blurbText);
  return facts.filter((fact) => {
    if (natural && (fact.type === 'built' || fact.type === 'style')) return false;
    if (fact.type === 'style' && /prehistoric|доисторическ/i.test(`${fact.value.en} ${fact.value.ru ?? ''}`)) {
      return false;
    }
    return true;
  });
}

function mergeFacts(base: TargetFact[] | undefined, patch: TargetFact[] | undefined): TargetFact[] {
  const current = base ?? [];
  if (!patch || patch.length === 0) return current;
  const replaced = new Set(patch.map((f) => f.type));
  return [...current.filter((f) => !replaced.has(f.type)), ...patch];
}

/**
 * Компиляция пака: строки кэша Wikidata → цели. Порядок:
 * 1) строки исключённых QID отбрасываются; 2) строки с одинаковым id и тем же QID — дубли, берётся первая;
 *    разные QID на один id — ошибка (нужно выбрать через exclude); 3) tier по sitelinks;
 * 4) overrides (по QID или id); 5) add; 6) проверка: схема, en+ru, регион, уникальность id.
 * При любых ошибках бросает PackCompileError со списком всех проблем.
 */
export function compilePack(pack: PackConfig, rows: readonly WikidataRow[]): CompiledPack {
  const problems: string[] = [];
  const warnings: string[] = [];
  const ids = packIds(pack);

  const excludeReasons = new Map(pack.exclude.map((e) => [e.qid, e.reason]));
  const usedExcludes = new Set<string>();

  const byId = new Map<string, Target>();
  const conflicts = new Map<string, Map<string, string>>();

  rows.forEach((row, rowIndex) => {
    const qid = row.item?.trim() ?? '';
    if (!QidSchema.safeParse(qid).success) {
      problems.push(`row #${rowIndex}: ?item "${qid}" is not a Wikidata QID`);
      return;
    }
    if (excludeReasons.has(qid)) {
      usedExcludes.add(qid);
      return;
    }

    const countryCode = (row.countryCode ?? '').trim().toUpperCase();
    const id =
      ids.from === 'countryCode'
        ? `${ids.prefix}${countryCode.toLowerCase()}`
        : `${ids.prefix}${qid.toLowerCase()}`;
    if (ids.from === 'countryCode' && !countryCode) {
      problems.push(`${qid}: no ?countryCode, cannot build target id`);
      return;
    }

    const existing = byId.get(id);
    if (existing) {
      if (existing.qid !== qid) {
        const set = conflicts.get(id) ?? new Map([[existing.qid ?? '?', existing.name.en]]);
        set.set(qid, row.nameEn ?? '');
        conflicts.set(id, set);
      }
      return;
    }

    const lat = Number.parseFloat(row.lat ?? '');
    const lon = Number.parseFloat(row.lon ?? '');
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      problems.push(`${qid} (${row.nameEn ?? '?'}): missing or invalid ?lat/?lon`);
      return;
    }
    const sitelinksRaw = row.sitelinks !== undefined ? Number.parseInt(row.sitelinks, 10) : Number.NaN;

    const target: Target = {
      id,
      kind: pack.kind,
      name: textFromRow(row, 'name') ?? { en: '' },
      point: { lat: roundCoord(lat), lon: roundCoord(lon) },
      tier: 3,
      countryCode,
      countryName: textFromRow(row, 'country') ?? { en: '' },
      qid,
    };
    const hint = textFromRow(row, 'hint');
    if (hint) target.hint = hint;
    const place = textFromRow(row, 'place');
    if (place) target.place = place;
    if (row.continent?.trim()) target.continent = row.continent.trim();
    if (Number.isFinite(sitelinksRaw)) {
      target.sitelinks = sitelinksRaw;
      target.tier = tierFromSitelinks(sitelinksRaw, pack.tiers);
    } else {
      warnings.push(`${qid}: no ?sitelinks, tier defaults to 3`);
    }
    const facts = factsFromRow(row).filter((fact) => {
      if (fact.type !== 'nativeName') return true;
      // Английское «местное» имя, совпадающее с названием вопроса, карточку не обогащает
      return fact.value !== target.name.en && fact.value !== target.name.ru;
    });
    if (facts.length > 0) target.facts = facts;
    byId.set(id, target);
  });

  for (const [id, candidates] of conflicts) {
    const list = [...candidates].map(([q, n]) => `${q} (${n})`).join(', ');
    problems.push(
      `target "${id}" has several Wikidata candidates: ${list} — keep one, move the rest to "exclude" with a reason`,
    );
  }

  for (const qid of excludeReasons.keys()) {
    if (!usedExcludes.has(qid)) warnings.push(`exclude ${qid}: not found in cached rows (stale?)`);
  }

  const allowOcean = new Set<string>();

  for (const [key, ov] of Object.entries(pack.overrides)) {
    const isQid = /^Q[1-9]\d*$/.test(key);
    const matched = [...byId.values()].filter((t) => (isQid ? t.qid === key : t.id === key));
    if (matched.length === 0) {
      warnings.push(`override "${key}": no matching target (stale?)`);
      continue;
    }
    for (const t of matched) {
      if (ov.tier !== undefined) t.tier = ov.tier;
      const name = mergeText(t.name, ov.name);
      if (name) t.name = name;
      const hint = mergeText(t.hint, ov.hint);
      if (hint) t.hint = hint;
      const place = mergeText(t.place, ov.place);
      if (place) t.place = place;
      const countryName = mergeText(t.countryName, ov.countryName);
      if (countryName) t.countryName = countryName;
      if (ov.point) t.point = { lat: roundCoord(ov.point.lat), lon: roundCoord(ov.point.lon) };
      if (ov.countryCode) t.countryCode = ov.countryCode;
      if (ov.continent) t.continent = ov.continent;
      if (ov.facts) t.facts = mergeFacts(t.facts, ov.facts);
      if (ov.allowOcean) allowOcean.add(t.id);
    }
  }

  for (const add of pack.add) {
    if (byId.has(add.id)) {
      problems.push(`add "${add.id}": id already produced from Wikidata (exclude it first)`);
      continue;
    }
    const target: Target = {
      id: add.id,
      kind: add.kind ?? pack.kind,
      name: add.name,
      point: { lat: roundCoord(add.point.lat), lon: roundCoord(add.point.lon) },
      tier: add.tier,
      countryCode: add.countryCode,
      countryName: add.countryName,
    };
    if (add.hint) target.hint = add.hint;
    if (add.place) target.place = add.place;
    if (add.continent) target.continent = add.continent;
    if (add.qid) target.qid = add.qid;
    if (add.sitelinks !== undefined) target.sitelinks = add.sitelinks;
    if (add.facts) target.facts = add.facts;
    if (add.allowOcean) allowOcean.add(add.id);
    byId.set(add.id, target);
  }

  if (pack.allowOcean) {
    for (const id of byId.keys()) allowOcean.add(id);
  }

  for (const t of byId.values()) {
    let facts = withCountryFact(t.facts ?? [], t.countryName);
    if (t.kind === 'landmark') facts = sanitizeLandmarkFacts(facts);
    t.facts = orderFacts(facts);
    if (pack.placeHint === false) {
      delete t.hint;
    } else if (pack.countryHint === false) {
      const hint = stripCountryFromHint(t.hint, t.countryName);
      if (hint) t.hint = hint;
      else delete t.hint;
    }
  }

  const targets = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));

  const seenQids = new Map<string, string>();
  for (const t of targets) {
    const label = `${t.id} (${t.qid ?? 'manual'})`;
    const parsed = TargetSchema.safeParse(t);
    if (!parsed.success) {
      problems.push(`${label}: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
      continue;
    }
    const texts: Array<[string, LocalizedText | undefined]> = [
      ['name', t.name],
      ['countryName', t.countryName],
      ['hint', t.hint],
      ['place', t.place],
    ];
    for (const [field, text] of texts) {
      if (!text) continue;
      if (!text.en?.trim()) problems.push(`${label}: ${field}.en is empty`);
      if (!text.ru?.trim()) problems.push(`${label}: ${field}.ru is missing — add it via overrides`);
    }
    if (!isPointInRegion(t.point, pack.region)) {
      problems.push(
        `${label}: point ${t.point.lat},${t.point.lon} is outside region "${pack.region}"`,
      );
    }
    if (t.qid) {
      const other = seenQids.get(t.qid);
      if (other) problems.push(`${label}: QID ${t.qid} is also used by ${other}`);
      seenQids.set(t.qid, t.id);
    }
  }

  if (problems.length > 0) {
    throw new PackCompileError(pack.id, problems);
  }

  const config: RoundConfig = {
    id: pack.id,
    title: pack.title,
    description: pack.description,
    task: pack.task,
    region: pack.region,
    difficulty: pack.difficulty,
    source: { dataset: pack.id, filter: { kinds: [...new Set([pack.kind, ...targets.map((t) => t.kind)])] } },
    questionCount: pack.round.questionCount,
    timeLimitMs: pack.round.timeLimitMs,
    order: pack.round.order,
    scoring: pack.scoring,
    countryHint: pack.countryHint,
    placeHint: pack.placeHint,
  };
  if (pack.round.pauseBetweenQuestionsMs !== undefined) {
    config.pauseBetweenQuestionsMs = pack.round.pauseBetweenQuestionsMs;
  }

  return { config, targets, warnings, allowOceanIds: [...allowOcean].sort() };
}
