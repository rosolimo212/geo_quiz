// Скачивает кэш озёр Natural Earth (public domain) в sources/natural-earth/.
// Сборка карт после этого работает без сети, как кэш Wikidata (D25, D52).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONTENT_ROOT } from './packs-lib.js';

const __filename = fileURLToPath(import.meta.url);
export const NATURAL_EARTH_DIR = path.join(CONTENT_ROOT, 'sources', 'natural-earth');

const LAKES = [
  {
    file: 'ne_50m_lakes.geojson',
    url: 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_50m_lakes.geojson',
  },
  {
    file: 'ne_10m_lakes.geojson',
    url: 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_lakes.geojson',
  },
] as const;

async function download(url: string, dest: string): Promise<void> {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'GeoDarts/0.1 (https://geodarts.kotelok.space; content pipeline)' },
  });
  if (!response.ok) {
    throw new Error(`не удалось скачать ${url}: HTTP ${response.status}`);
  }
  const text = await response.text();
  JSON.parse(text);
  fs.writeFileSync(dest, text, 'utf8');
}

async function main(): Promise<void> {
  fs.mkdirSync(NATURAL_EARTH_DIR, { recursive: true });
  for (const item of LAKES) {
    const dest = path.join(NATURAL_EARTH_DIR, item.file);
    process.stdout.write(`[@geo/content] ${item.file}… `);
    await download(item.url, dest);
    console.log('ok');
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((err) => {
    console.error(`[@geo/content] ${(err as Error).message}`);
    process.exit(1);
  });
}
