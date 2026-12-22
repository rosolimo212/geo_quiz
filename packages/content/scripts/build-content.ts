// Сборка контента без сети (D3, D24, D25):
// 1. Читает packs/*.yaml и их кэши sources/wikidata/<id>.json, компилирует через compilePack
//    → data/packs/<id>.json (цели) и data/rounds.json (RoundConfig[] с task и region)
// 2. Генерирует src/packs.generated.ts — статические импорты целей для браузера
// 3. Собирает карты: мир land+lakes 50m и обрезанные регионы 10m (D52, D53)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type CompiledPack, type PackConfig, type RoundConfig, compilePack } from '@geo/shared';
import { buildAllMaps } from './build-maps.js';
import { CONTENT_ROOT, DATA_DIR, loadAllPacks, readPackCache } from './packs-lib.js';

const __filename = fileURLToPath(import.meta.url);
const PACKS_DATA_DIR = path.join(DATA_DIR, 'packs');
const GENERATED_INDEX = path.join(CONTENT_ROOT, 'src', 'packs.generated.ts');

export function buildPack(pack: PackConfig): CompiledPack {
  const cache = readPackCache(pack);
  return compilePack(pack, cache.rows);
}

function toIdentifier(packId: string): string {
  return `pack_${packId.replace(/-/g, '_')}`;
}

function renderGeneratedIndex(packIds: string[]): string {
  const imports = packIds
    .map((id) => `import ${toIdentifier(id)} from '../data/packs/${id}.json';`)
    .join('\n');
  const entries = packIds.map((id) => `  '${id}': ${toIdentifier(id)} as Target[],`).join('\n');
  return [
    '// Файл создаётся скриптом scripts/build-content.ts — не редактировать вручную.',
    "import type { Target } from '@geo/shared';",
    imports,
    '',
    'export const generatedPackTargets: Record<string, Target[]> = {',
    entries,
    '};',
    '',
  ].join('\n');
}

function main(): void {
  const packs = loadAllPacks();
  if (packs.length === 0) throw new Error('no packs found in packages/content/packs/');

  const failures: string[] = [];
  const compiled: CompiledPack[] = [];
  for (const pack of packs) {
    try {
      const result = buildPack(pack);
      for (const w of result.warnings) console.warn(`[@geo/content] warning ${pack.id}: ${w}`);
      compiled.push(result);
    } catch (err) {
      failures.push((err as Error).message);
    }
  }
  if (failures.length > 0) {
    throw new Error(`content build failed:\n${failures.join('\n')}`);
  }

  fs.rmSync(PACKS_DATA_DIR, { recursive: true, force: true });
  fs.mkdirSync(PACKS_DATA_DIR, { recursive: true });
  for (const { config, targets } of compiled) {
    fs.writeFileSync(
      path.join(PACKS_DATA_DIR, `${config.id}.json`),
      `${JSON.stringify(targets, null, 2)}\n`,
      'utf8',
    );
  }

  const rounds: RoundConfig[] = compiled.map((c) => c.config);
  fs.writeFileSync(path.join(DATA_DIR, 'rounds.json'), `${JSON.stringify(rounds, null, 2)}\n`, 'utf8');
  fs.writeFileSync(GENERATED_INDEX, renderGeneratedIndex(rounds.map((r) => r.id)), 'utf8');

  const maps = buildAllMaps();

  const summary = compiled
    .map(({ config, targets }) => {
      const tiers = [1, 2, 3].map((t) => targets.filter((x) => x.tier === t).length).join('/');
      return `${config.id}: ${targets.length} targets (tiers 1/2/3 = ${tiers})`;
    })
    .join('; ');
  console.log(
    `[@geo/content] Built ${compiled.length} pack(s): ${summary}; ${maps.worldLand}, ${maps.worldLakes}, maps/${maps.regions.join(',')}.`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  try {
    main();
  } catch (err) {
    console.error(`[@geo/content] ${(err as Error).message}`);
    process.exit(1);
  }
}
