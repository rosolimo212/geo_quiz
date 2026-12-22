// Выгрузка фактов из Wikidata в кэш паков (D25). Единственный скрипт проекта, которому нужна сеть.
// Запуск: `npm run fetch:wikidata -- capitals` (один пак) или `npm run fetch:wikidata` (все паки).
// Результат: packages/content/sources/wikidata/<packId>.json — коммитится в репозиторий.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type PackConfig, type WikidataCache, type WikidataRow, buildPackQuery } from '@geo/shared';
import {
  CONTENT_ROOT,
  WIKIDATA_CACHE_DIR,
  cachePath,
  listPackFiles,
  loadPackFile,
  normalizeBindings,
  queryHash,
} from './packs-lib.js';

const SPARQL_ENDPOINT = 'https://query.wikidata.org/sparql';
// Политика Wikimedia требует осмысленный User-Agent с контактом
const USER_AGENT = 'GeoDarts/0.1 (https://geodarts.kotelok.space; content pipeline)';
const MAX_ATTEMPTS = 5;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runSparql(query: string): Promise<Array<Record<string, { type: string; value: string }>>> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(SPARQL_ENDPOINT, {
        method: 'POST',
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/sparql-results+json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ query }).toString(),
        signal: AbortSignal.timeout(90_000),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          results: { bindings: Array<Record<string, { type: string; value: string }>> };
        };
        return json.results.bindings;
      }
      const body = (await res.text()).slice(0, 500);
      // Ошибка в самом запросе — повторять бессмысленно
      if (res.status === 400) {
        throw Object.assign(new Error(`SPARQL syntax error (HTTP 400): ${body}`), { fatal: true });
      }
      lastError = new Error(`HTTP ${res.status}: ${body}`);
      const retryAfter = Number.parseInt(res.headers.get('retry-after') ?? '', 10);
      if (attempt < MAX_ATTEMPTS) {
        await sleep(Number.isFinite(retryAfter) ? retryAfter * 1000 : 2000 * 2 ** (attempt - 1));
      }
    } catch (err) {
      if ((err as { fatal?: boolean }).fatal) throw err;
      lastError = err;
      if (attempt < MAX_ATTEMPTS) await sleep(2000 * 2 ** (attempt - 1));
    }
    console.warn(`[fetch:wikidata] attempt ${attempt}/${MAX_ATTEMPTS} failed: ${String(lastError)}`);
  }
  throw new Error(`Wikidata query failed after ${MAX_ATTEMPTS} attempts: ${String(lastError)}`);
}

// Население столиц отдельным лёгким запросом: в общем запросе пака Wikidata отвечает ошибкой.
async function enrichCapitalPopulation(rows: WikidataRow[]): Promise<void> {
  const qids = [...new Set(rows.map((r) => r.item).filter((id): id is string => Boolean(id)))];
  const values = qids.map((id) => `wd:${id}`).join(' ');
  console.log(`[fetch:wikidata] capitals: population for ${qids.length} cities…`);
  // Сначала пробуем население вместе с годом оценки; если Wikidata не успевает — только число.
  const withYear = `SELECT ?item (MAX(?pop) AS ?population) (MAX(?year) AS ?populationYear) WHERE {
    VALUES ?item { ${values} }
    ?item p:P1082 ?stmt .
    ?stmt psv:P1082 ?val .
    ?val wikibase:quantityAmount ?pop .
    OPTIONAL { ?stmt pq:P585 ?date . BIND(YEAR(?date) AS ?year) }
    FILTER NOT EXISTS { ?stmt wikibase:rank wikibase:DeprecatedRank }
  } GROUP BY ?item`;
  const popOnly = `SELECT ?item (MAX(?pop) AS ?population) WHERE { VALUES ?item { ${values} } ?item wdt:P1082 ?pop . } GROUP BY ?item`;
  let extra: WikidataRow[];
  try {
    extra = normalizeBindings(await runSparql(withYear));
  } catch (err) {
    console.warn(`[fetch:wikidata] capitals: population+year failed (${String(err)}), retrying population only`);
    extra = normalizeBindings(await runSparql(popOnly));
  }
  const byItem = new Map(extra.map((r) => [r.item, r]));
  let filled = 0;
  for (const row of rows) {
    const found = row.item ? byItem.get(row.item) : undefined;
    if (found?.population) {
      row.population = found.population;
      if (found.populationYear) row.populationYear = found.populationYear;
      filled += 1;
    }
  }
  // У нового объекта «Managua (city)» населения нет — берём у основного объекта Манагуа (Q3274).
  const managua = rows.find((r) => r.item === 'Q131546626' && !r.population);
  if (managua) {
    const fallback = normalizeBindings(
      await runSparql('SELECT (MAX(?pop) AS ?population) WHERE { wd:Q3274 wdt:P1082 ?pop }'),
    );
    if (fallback[0]?.population) {
      managua.population = fallback[0].population;
      filled += 1;
    }
  }
  console.log(`[fetch:wikidata] capitals: population filled for ${filled} row(s)`);
}

// Описание, стиль и год достопримечательностей — отдельным запросом: вместе с основным Wikidata не успевает.
async function enrichLandmarkFacts(rows: WikidataRow[]): Promise<void> {
  const qids = [...new Set(rows.map((r) => r.item).filter((id): id is string => Boolean(id)))];
  const values = qids.map((id) => `wd:${id}`).join(' ');
  const query = `SELECT ?item ?descEn ?descRu ?styleEn ?styleRu ?builtYear WHERE {
    VALUES ?item { ${values} }
    OPTIONAL { ?item schema:description ?descEn FILTER(LANG(?descEn) = "en") }
    OPTIONAL { ?item schema:description ?descRu FILTER(LANG(?descRu) = "ru") }
    OPTIONAL {
      SELECT ?item (SAMPLE(?stEn) AS ?styleEn) (SAMPLE(?stRu) AS ?styleRu) WHERE {
        ?item wdt:P149 ?style .
        ?style rdfs:label ?stEn FILTER(LANG(?stEn) = "en")
        OPTIONAL { ?style rdfs:label ?stRu FILTER(LANG(?stRu) = "ru") }
      } GROUP BY ?item
    }
    OPTIONAL {
      SELECT ?item (MIN(?y) AS ?builtYear) WHERE {
        ?item wdt:P571 ?inception .
        BIND(YEAR(?inception) AS ?y)
      } GROUP BY ?item
    }
  }`;
  console.log(`[fetch:wikidata] europe-landmarks: descriptions for ${qids.length} places…`);
  const extra = normalizeBindings(await runSparql(query));
  const byItem = new Map(extra.map((r) => [r.item, r]));
  let filled = 0;
  for (const row of rows) {
    const found = row.item ? byItem.get(row.item) : undefined;
    if (!found) continue;
    if (found.descEn) row.descEn = found.descEn;
    if (found.descRu) row.descRu = found.descRu;
    if (found.styleEn) row.styleEn = found.styleEn;
    if (found.styleRu) row.styleRu = found.styleRu;
    if (found.builtYear) row.builtYear = found.builtYear;
    if (found.descEn) filled += 1;
  }
  console.log(`[fetch:wikidata] europe-landmarks: descriptions filled for ${filled} row(s)`);
}

// Wikidata хранит годы астрономически: 0 = 1 до н. э., −489 = 490 до н. э.
function historicalYear(wikidataYear: number): number {
  return wikidataYear <= 0 ? wikidataYear - 1 : wikidataYear;
}

function yearHint(year: number, endYear?: number): { en: string; ru: string } {
  const one = (y: number) =>
    y < 0 ? { en: `${Math.abs(y)} BC`, ru: `${Math.abs(y)} до н. э.` } : { en: String(y), ru: String(y) };
  if (endYear !== undefined && endYear !== year) {
    const start = one(year);
    const end = one(endYear);
    return { en: `${start.en}–${end.en}`, ru: `${start.ru}–${end.ru}` };
  }
  return one(year);
}

// Несколько координат одного объекта дают несколько строк SPARQL. Оставляем первую
// и потом копируем факты на все строки с тем же QID — иначе дата может попасть на дубль.
function collapseRowsByItem(rows: WikidataRow[]): WikidataRow[] {
  const seen = new Set<string>();
  const out: WikidataRow[] = [];
  for (const row of rows) {
    const id = row.item;
    if (id) {
      if (seen.has(id)) continue;
      seen.add(id);
    }
    out.push(row);
  }
  return out;
}

function rowsByItem(rows: WikidataRow[]): Map<string, WikidataRow[]> {
  const map = new Map<string, WikidataRow[]>();
  for (const row of rows) {
    if (!row.item) continue;
    const list = map.get(row.item) ?? [];
    list.push(row);
    map.set(row.item, list);
  }
  return map;
}

function parseWikidataTime(raw: string | undefined): {
  year: number;
  month?: number;
  day?: number;
  precision: number;
} | null {
  if (!raw) return null;
  const m = /^([+-]?)(\d{1,6})-(\d{2})-(\d{2})/.exec(raw);
  if (!m) return null;
  const sign = m[1] === '-' ? -1 : 1;
  const wikiYear = sign * Number.parseInt(m[2]!, 10);
  const month = Number.parseInt(m[3]!, 10);
  const day = Number.parseInt(m[4]!, 10);
  return {
    year: historicalYear(wikiYear),
    month: month >= 1 ? month : undefined,
    day: day >= 1 ? day : undefined,
    precision: 11,
  };
}

function bilingualPair(en: string | undefined, ru: string | undefined): string | null {
  const left = en?.trim();
  if (!left) return null;
  const right = ru?.trim() || left;
  return `${left}¦${right}`;
}

function mergeListField(row: WikidataRow, key: string, pair: string | null): void {
  if (!pair) return;
  const current = row[key]?.trim();
  if (!current) {
    row[key] = pair;
    return;
  }
  const seen = new Set(current.split('|').map((p) => p.split('¦')[0]!.toLowerCase()));
  const en = pair.split('¦')[0]!.toLowerCase();
  if (seen.has(en)) return;
  row[key] = `${current}|${pair}`;
}

// Дата, стороны, полководцы и победитель — отдельными запросами: вместе Wikidata не успевает.
async function enrichBattleFacts(rows: WikidataRow[]): Promise<void> {
  const qids = [...new Set(rows.map((r) => r.item).filter((id): id is string => Boolean(id)))];
  const values = qids.map((id) => `wd:${id}`).join(' ');
  const byItem = rowsByItem(rows);

  console.log(`[fetch:wikidata] historical-battles: dates for ${qids.length} battles…`);
  const dateQuery = `SELECT ?item ?when ?whenPrec ?start ?startPrec ?end ?endPrec WHERE {
    VALUES ?item { ${values} }
    OPTIONAL {
      ?item p:P585 ?whenStmt .
      ?whenStmt psv:P585 ?whenNode .
      ?whenNode wikibase:timeValue ?when ; wikibase:timePrecision ?whenPrec .
      FILTER NOT EXISTS { ?whenStmt wikibase:rank wikibase:DeprecatedRank }
    }
    OPTIONAL {
      ?item p:P580 ?startStmt .
      ?startStmt psv:P580 ?startNode .
      ?startNode wikibase:timeValue ?start ; wikibase:timePrecision ?startPrec .
      FILTER NOT EXISTS { ?startStmt wikibase:rank wikibase:DeprecatedRank }
    }
    OPTIONAL {
      ?item p:P582 ?endStmt .
      ?endStmt psv:P582 ?endNode .
      ?endNode wikibase:timeValue ?end ; wikibase:timePrecision ?endPrec .
      FILTER NOT EXISTS { ?endStmt wikibase:rank wikibase:DeprecatedRank }
    }
  }`;
  for (const extra of normalizeBindings(await runSparql(dateQuery))) {
    const group = extra.item ? byItem.get(extra.item) : undefined;
    if (!group || group[0]?.battleYear) continue;
    const point = parseWikidataTime(extra.when);
    const start = parseWikidataTime(extra.start);
    const end = parseWikidataTime(extra.end);
    const begin = point ?? start;
    if (!begin) continue;
    const prec = Number.parseInt(extra.whenPrec ?? extra.startPrec ?? '11', 10);
    const patch: WikidataRow = { battleYear: String(begin.year) };
    if (prec >= 10 && begin.month) patch.battleMonth = String(begin.month);
    if (prec >= 11 && begin.day) patch.battleDay = String(begin.day);
    let endYear: number | undefined;
    if (end && (!point || end.year !== begin.year || end.month !== begin.month || end.day !== begin.day)) {
      const endPrec = Number.parseInt(extra.endPrec ?? '11', 10);
      patch.battleEndYear = String(end.year);
      endYear = end.year;
      if (endPrec >= 10 && end.month) patch.battleEndMonth = String(end.month);
      if (endPrec >= 11 && end.day) patch.battleEndDay = String(end.day);
    }
    const hint = yearHint(begin.year, endYear);
    patch.hintEn = hint.en;
    patch.hintRu = hint.ru;
    for (const row of group) Object.assign(row, patch);
  }

  console.log(`[fetch:wikidata] historical-battles: sides, commanders, victors…`);
  const peopleQuery = `SELECT ?item ?kind ?en ?ru WHERE {
    VALUES ?item { ${values} }
    {
      ?item p:P710 ?st .
      ?st ps:P710 ?side .
      FILTER NOT EXISTS { ?side wdt:P31 wd:Q5 }
      BIND("side" AS ?kind)
      OPTIONAL { ?side rdfs:label ?en FILTER(LANG(?en) = "en") }
      OPTIONAL { ?side rdfs:label ?ru FILTER(LANG(?ru) = "ru") }
    } UNION {
      ?item p:P710 ?st .
      ?st pq:P4791 ?person .
      BIND("commander" AS ?kind)
      OPTIONAL { ?person rdfs:label ?en FILTER(LANG(?en) = "en") }
      OPTIONAL { ?person rdfs:label ?ru FILTER(LANG(?ru) = "ru") }
    } UNION {
      ?item p:P710 ?st .
      ?st ps:P710 ?side .
      ?st pq:P3831 wd:Q18560095 .
      BIND("victor" AS ?kind)
      OPTIONAL { ?side rdfs:label ?en FILTER(LANG(?en) = "en") }
      OPTIONAL { ?side rdfs:label ?ru FILTER(LANG(?ru) = "ru") }
    }
  }`;
  for (const extra of normalizeBindings(await runSparql(peopleQuery))) {
    const group = extra.item ? byItem.get(extra.item) : undefined;
    if (!group) continue;
    const pair = bilingualPair(extra.en, extra.ru);
    for (const row of group) {
      if (extra.kind === 'side') mergeListField(row, 'belligerents', pair);
      if (extra.kind === 'commander') mergeListField(row, 'commanders', pair);
      if (extra.kind === 'victor') mergeListField(row, 'victor', pair);
    }
  }

  let dated = 0;
  for (const row of rows) {
    if (row.battleYear) dated += 1;
  }
  console.log(`[fetch:wikidata] historical-battles: dates filled for ${dated} row(s)`);
}

async function fetchPack(pack: PackConfig): Promise<void> {
  const query = buildPackQuery(pack);
  console.log(`[fetch:wikidata] ${pack.id}: querying Wikidata…`);
  const bindings = await runSparql(query);
  const rows = collapseRowsByItem(normalizeBindings(bindings));
  if (pack.id === 'capitals') {
    await enrichCapitalPopulation(rows);
  }
  if (pack.id === 'europe-landmarks') {
    await enrichLandmarkFacts(rows);
  }
  if (pack.id === 'historical-battles') {
    await enrichBattleFacts(rows);
  }
  const cache: WikidataCache = {
    packId: pack.id,
    fetchedAt: new Date().toISOString(),
    queryHash: queryHash(query),
    rows,
  };
  fs.mkdirSync(WIKIDATA_CACHE_DIR, { recursive: true });
  fs.writeFileSync(cachePath(pack.id), `${JSON.stringify(cache, null, 2)}\n`, 'utf8');
  console.log(
    `[fetch:wikidata] ${pack.id}: ${rows.length} row(s) → ${path.relative(CONTENT_ROOT, cachePath(pack.id))}`,
  );
}

async function main(): Promise<void> {
  const requested = process.argv.slice(2).filter((a) => !a.startsWith('-'));
  const files = requested.length > 0 ? requested.map((id) => `${id}.yaml`) : listPackFiles();
  if (files.length === 0) throw new Error('no packs found in packages/content/packs/');
  for (const file of files) {
    await fetchPack(loadPackFile(file));
    // Пауза между паками, чтобы не нагружать публичный сервис
    if (files.length > 1) await sleep(1500);
  }
  console.log('[fetch:wikidata] done. Now run `npm run build:content`.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`[fetch:wikidata] ${(err as Error).message}`);
    process.exit(1);
  });
}
