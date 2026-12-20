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

async function fetchPack(pack: PackConfig): Promise<void> {
  const query = buildPackQuery(pack);
  console.log(`[fetch:wikidata] ${pack.id}: querying Wikidata…`);
  const bindings = await runSparql(query);
  const rows = normalizeBindings(bindings);
  if (pack.id === 'capitals') {
    await enrichCapitalPopulation(rows);
  }
  if (pack.id === 'europe-landmarks') {
    await enrichLandmarkFacts(rows);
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
