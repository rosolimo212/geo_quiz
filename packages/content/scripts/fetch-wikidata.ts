// Выгрузка фактов из Wikidata в кэш паков (D25). Единственный скрипт проекта, которому нужна сеть.
// Запуск: `npm run fetch:wikidata -- capitals` (один пак) или `npm run fetch:wikidata` (все паки).
// Результат: packages/content/sources/wikidata/<packId>.json — коммитится в репозиторий.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type PackConfig, type WikidataCache, buildPackQuery } from '@geo/shared';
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

async function fetchPack(pack: PackConfig): Promise<void> {
  const query = buildPackQuery(pack);
  console.log(`[fetch:wikidata] ${pack.id}: querying Wikidata…`);
  const bindings = await runSparql(query);
  const rows = normalizeBindings(bindings);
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
