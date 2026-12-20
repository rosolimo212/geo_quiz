// Общие функции для скриптов паков (Node, с I/O): чтение YAML паков, хэш запроса,
// нормализация ответа SPARQL и чтение/запись кэша Wikidata (D24, D25).

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type PackConfig,
  PackConfigSchema,
  type WikidataCache,
  WikidataCacheSchema,
  type WikidataRow,
  buildPackQuery,
} from '@geo/shared';
import { parse as parseYaml } from 'yaml';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const CONTENT_ROOT = path.resolve(__dirname, '..');
export const PACKS_DIR = path.join(CONTENT_ROOT, 'packs');
export const WIKIDATA_CACHE_DIR = path.join(CONTENT_ROOT, 'sources', 'wikidata');
export const DATA_DIR = path.join(CONTENT_ROOT, 'data');

export function listPackFiles(): string[] {
  if (!fs.existsSync(PACKS_DIR)) return [];
  return fs
    .readdirSync(PACKS_DIR)
    .filter((f) => f.endsWith('.yaml') || f.endsWith('.yml'))
    .sort();
}

/**
 * Читает и валидирует один пак. Ошибки — с именем файла и путём к полю, чтобы человек понял, что чинить.
 */
export function loadPackFile(file: string): PackConfig {
  const fullPath = path.isAbsolute(file) ? file : path.join(PACKS_DIR, file);
  const fileName = path.basename(fullPath);
  let raw: unknown;
  try {
    raw = parseYaml(fs.readFileSync(fullPath, 'utf8'));
  } catch (err) {
    throw new Error(`packs/${fileName}: invalid YAML — ${(err as Error).message}`);
  }
  const parsed = PackConfigSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `    ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(`packs/${fileName}: does not match PackConfigSchema:\n${issues}`);
  }
  const expectedId = fileName.replace(/\.ya?ml$/, '');
  if (parsed.data.id !== expectedId) {
    throw new Error(`packs/${fileName}: id "${parsed.data.id}" must equal file name "${expectedId}"`);
  }
  return parsed.data;
}

export function loadAllPacks(): PackConfig[] {
  return listPackFiles().map((f) => loadPackFile(f));
}

/**
 * Хэш итогового запроса (пробелы схлопываются) — по нему сборка понимает, что кэш устарел.
 */
export function queryHash(query: string): string {
  const normalized = query.replace(/\s+/g, ' ').trim();
  return createHash('sha256').update(normalized).digest('hex').slice(0, 16);
}

export function packQueryHash(pack: PackConfig): string {
  return queryHash(buildPackQuery(pack));
}

interface SparqlBinding {
  type: string;
  value: string;
}

const ENTITY_PREFIX = 'http://www.wikidata.org/entity/';

/**
 * Ответ SPARQL JSON → строки кэша: сущности → QID, ?coord (WKT Point) → lat/lon.
 */
export function normalizeBindings(bindings: Array<Record<string, SparqlBinding>>): WikidataRow[] {
  const rows = bindings.map((b) => {
    const row: WikidataRow = {};
    for (const [key, cell] of Object.entries(b)) {
      if (cell.type === 'uri' && cell.value.startsWith(ENTITY_PREFIX)) {
        row[key] = cell.value.slice(ENTITY_PREFIX.length);
      } else {
        row[key] = cell.value;
      }
    }
    if (row.coord !== undefined) {
      const m = /^Point\(\s*(-?[\d.eE+-]+)\s+(-?[\d.eE+-]+)\s*\)$/.exec(row.coord);
      if (m && row.lat === undefined && row.lon === undefined) {
        row.lon = m[1]!;
        row.lat = m[2]!;
      }
      delete row.coord;
    }
    return row;
  });
  return sortRows(rows);
}

function rowKey(row: WikidataRow): string {
  return JSON.stringify(Object.keys(row).sort().map((k) => [k, row[k]]));
}

/**
 * Детерминированный порядок строк: по QID (численно), затем по полному содержимому.
 */
export function sortRows(rows: WikidataRow[]): WikidataRow[] {
  const qnum = (r: WikidataRow) => Number.parseInt((r.item ?? 'Q0').slice(1), 10) || 0;
  return [...rows]
    .map((r) => Object.fromEntries(Object.keys(r).sort().map((k) => [k, r[k]!])) as WikidataRow)
    .sort((a, b) => {
      const ka = rowKey(a);
      const kb = rowKey(b);
      return qnum(a) - qnum(b) || (ka < kb ? -1 : ka > kb ? 1 : 0);
    });
}

export function cachePath(packId: string): string {
  return path.join(WIKIDATA_CACHE_DIR, `${packId}.json`);
}

/**
 * Читает кэш пака и проверяет, что он сделан именно для текущего запроса.
 */
export function readPackCache(pack: PackConfig): WikidataCache {
  const file = cachePath(pack.id);
  const rel = path.relative(CONTENT_ROOT, file);
  if (!fs.existsSync(file)) {
    throw new Error(
      `pack "${pack.id}": Wikidata cache ${rel} is missing — run \`npm run fetch:wikidata -- ${pack.id}\` (needs network)`,
    );
  }
  const parsed = WikidataCacheSchema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
  if (!parsed.success) {
    throw new Error(`pack "${pack.id}": cache ${rel} is malformed — re-run fetch:wikidata`);
  }
  const expected = packQueryHash(pack);
  if (parsed.data.queryHash !== expected) {
    throw new Error(
      `pack "${pack.id}": cache ${rel} was fetched for another query (hash ${parsed.data.queryHash} ≠ ${expected}) — ` +
        `the source in packs/${pack.id}.yaml changed; run \`npm run fetch:wikidata -- ${pack.id}\``,
    );
  }
  return parsed.data;
}
