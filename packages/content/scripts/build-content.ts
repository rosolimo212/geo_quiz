// Скрипт сборки контента (Этап 2, решения D3, D7, D9, D13, D15, D16):
// 1. Читает raw/concap.csv, un_members.yaml, overrides.yaml → генерирует data/capitals.json
// 2. Копирует world-atlas/land-110m.json → data/land-110m.json (строго только objects.land, без границ)
// 3. Читает rounds/*.yaml, валидирует через RoundConfigSchema → генерирует data/rounds.json

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type RoundConfig,
  RoundConfigSchema,
  type Target,
  TargetSchema,
  type TargetTier,
} from '@geo/shared';
import { parse as parseYaml } from 'yaml';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CONTENT_ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(CONTENT_ROOT, 'data');

// Tier 1: наиболее известные мировые столицы
const TIER_1_CODES = new Set<string>([
  'AR', 'AT', 'AU', 'BE', 'BR', 'CA', 'CH', 'CL', 'CN', 'CO',
  'CU', 'CZ', 'DE', 'DK', 'EG', 'ES', 'FI', 'FR', 'GB', 'GR',
  'HU', 'ID', 'IE', 'IL', 'IN', 'IR', 'IS', 'IT', 'JP', 'KE',
  'KR', 'MA', 'MX', 'NL', 'NO', 'NZ', 'PE', 'PH', 'PK', 'PL',
  'PT', 'RU', 'SA', 'SE', 'SG', 'TH', 'TR', 'UA', 'US', 'VA',
  'VN', 'ZA',
]);

// Tier 3: островные государства, карликовые страны и менее известные столицы
const TIER_3_CODES = new Set<string>([
  'AD', 'AG', 'BB', 'BI', 'BJ', 'BN', 'BT', 'BW', 'BZ', 'CF',
  'CG', 'COM', 'KM', 'CV', 'DJ', 'DM', 'ER', 'FJ', 'FM', 'GA',
  'GD', 'GM', 'GN', 'GQ', 'GW', 'GY', 'KI', 'KN', 'LC', 'LI',
  'LR', 'LS', 'MC', 'MH', 'MR', 'MT', 'MU', 'MV', 'MW', 'MZ',
  'NE', 'NR', 'PG', 'PW', 'SB', 'SC', 'SL', 'SM', 'SR', 'SS',
  'ST', 'SZ', 'TD', 'TG', 'TL', 'TO', 'TT', 'TV', 'VC', 'VU',
  'WS',
]);

function getDefaultTier(countryCode: string): TargetTier {
  if (TIER_1_CODES.has(countryCode)) return 1;
  if (TIER_3_CODES.has(countryCode)) return 3;
  return 2;
}

interface RawCsvRow {
  countryName: string;
  capitalName: string;
  lat: number;
  lon: number;
  countryCode: string;
  continent: string;
}

interface OverrideEntry {
  capitalName?: string;
  capitalNameRu?: string;
  countryName?: string;
  countryNameRu?: string;
  lat?: number;
  lon?: number;
  continent?: string;
  tier?: TargetTier;
}

/**
 * Парсит CSV-строку с учётом возможных кавычек.
 * ВАЖНО: код "NA" (Намибия) сохраняется как строка "NA", а не null/NaN.
 */
function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function loadRawConcapCsv(csvPath: string): Map<string, RawCsvRow> {
  const content = fs.readFileSync(csvPath, 'utf8');
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const byCode = new Map<string, RawCsvRow>();

  // Пропускаем заголовок (первую строку)
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]!);
    if (cols.length < 6) continue;

    const countryName = cols[0]!;
    const capitalName = cols[1]!;
    const lat = Number.parseFloat(cols[2]!);
    const lon = Number.parseFloat(cols[3]!);
    const rawCode = cols[4]!.toUpperCase();
    const continent = cols[5]!;

    // Игнорируем невалидные коды вроде "NULL", но сохраняем двухбуквенный "NA" (Намибия)
    if (!/^[A-Z]{2}$/.test(rawCode)) continue;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    byCode.set(rawCode, {
      countryName,
      capitalName,
      lat,
      lon,
      countryCode: rawCode,
      continent,
    });
  }

  return byCode;
}

export function loadUnMembers(yamlPath: string): string[] {
  const raw = parseYaml(fs.readFileSync(yamlPath, 'utf8')) as { codes?: unknown } | unknown[];
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.codes) ? raw.codes : [];
  return list.map((item) => {
    if (typeof item === 'string') return item.trim().toUpperCase();
    throw new Error(`Invalid country code in un_members.yaml: ${String(item)}`);
  });
}

export function loadOverrides(yamlPath: string): Record<string, OverrideEntry> {
  if (!fs.existsSync(yamlPath)) return {};
  const raw = parseYaml(fs.readFileSync(yamlPath, 'utf8')) as {
    overrides?: Record<string, OverrideEntry>;
  } | null;
  return raw?.overrides ?? {};
}

export function buildCapitals(): Target[] {
  const csvPath = path.join(CONTENT_ROOT, 'raw', 'concap.csv');
  const unMembersPath = path.join(CONTENT_ROOT, 'un_members.yaml');
  const overridesPath = path.join(CONTENT_ROOT, 'overrides.yaml');

  const csvByCode = loadRawConcapCsv(csvPath);
  const unCodes = loadUnMembers(unMembersPath);
  const overrides = loadOverrides(overridesPath);

  const targets: Target[] = [];

  for (const code of unCodes) {
    const base = csvByCode.get(code);
    const ov = overrides[code];

    if (!base && !ov) {
      throw new Error(`Country code "${code}" from un_members.yaml is missing in both concap.csv and overrides.yaml`);
    }

    const capitalEn = ov?.capitalName ?? base?.capitalName;
    const countryEn = ov?.countryName ?? base?.countryName;
    const lat = ov?.lat ?? base?.lat;
    const lon = ov?.lon ?? base?.lon;
    const continent = ov?.continent ?? base?.continent;
    const tier: TargetTier = ov?.tier ?? getDefaultTier(code);

    if (!capitalEn || capitalEn === 'N/A') {
      throw new Error(`Missing capitalName for country code "${code}"`);
    }
    if (!countryEn) {
      throw new Error(`Missing countryName for country code "${code}"`);
    }
    if (lat === undefined || lon === undefined || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      throw new Error(`Invalid coordinates for country code "${code}"`);
    }

    const nameObj: Target['name'] = { en: capitalEn };
    if (ov?.capitalNameRu) {
      nameObj.ru = ov.capitalNameRu;
    }

    const countryNameObj: Target['countryName'] = { en: countryEn };
    if (ov?.countryNameRu) {
      countryNameObj.ru = ov.countryNameRu;
    }

    const target: Target = TargetSchema.parse({
      id: `cap-${code.toLowerCase()}`,
      kind: 'capital',
      name: nameObj,
      hint: { ...countryNameObj },
      point: {
        lat: Number(lat.toFixed(6)),
        lon: Number(lon.toFixed(6)),
      },
      tier,
      countryCode: code,
      countryName: countryNameObj,
      continent,
    });

    targets.push(target);
  }

  // Стабильная сортировка по id
  targets.sort((a, b) => a.id.localeCompare(b.id));
  return targets;
}

export function buildLand110m(): Record<string, unknown> {
  const require = createRequire(import.meta.url);
  const worldAtlasLandPath = require.resolve('world-atlas/land-110m.json');
  const rawTopo = JSON.parse(fs.readFileSync(worldAtlasLandPath, 'utf8')) as {
    type: string;
    objects?: Record<string, unknown>;
    arcs: unknown;
    bbox?: unknown;
    transform?: unknown;
  };

  if (!rawTopo.objects || !rawTopo.objects.land) {
    throw new Error('world-atlas/land-110m.json does not contain objects.land');
  }

  // Жёсткое ограничение №1: оставляем строго только objects.land, никаких стран и границ
  return {
    type: rawTopo.type,
    objects: {
      land: rawTopo.objects.land,
    },
    arcs: rawTopo.arcs,
    ...(rawTopo.bbox ? { bbox: rawTopo.bbox } : {}),
    ...(rawTopo.transform ? { transform: rawTopo.transform } : {}),
  };
}

export function buildRounds(): RoundConfig[] {
  const roundsDir = path.join(CONTENT_ROOT, 'rounds');
  const files = fs
    .readdirSync(roundsDir)
    .filter((f) => f.endsWith('.yaml') || f.endsWith('.yml'))
    .sort();

  const configs: RoundConfig[] = [];
  for (const file of files) {
    const fullPath = path.join(roundsDir, file);
    const parsed = parseYaml(fs.readFileSync(fullPath, 'utf8'));
    const validated = RoundConfigSchema.parse(parsed);
    configs.push(validated);
  }
  return configs;
}

function main(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });

  const capitals = buildCapitals();
  const capitalsOutPath = path.join(DATA_DIR, 'capitals.json');
  fs.writeFileSync(capitalsOutPath, `${JSON.stringify(capitals, null, 2)}\n`, 'utf8');

  const land110m = buildLand110m();
  const landOutPath = path.join(DATA_DIR, 'land-110m.json');
  fs.writeFileSync(landOutPath, `${JSON.stringify(land110m)}\n`, 'utf8');

  const rounds = buildRounds();
  const roundsOutPath = path.join(DATA_DIR, 'rounds.json');
  fs.writeFileSync(roundsOutPath, `${JSON.stringify(rounds, null, 2)}\n`, 'utf8');

  console.log(
    `[@geo/content] Built ${capitals.length} capitals, land-110m.json, and ${rounds.length} round config(s).`,
  );
}

// Запускаем main(), если файл вызван напрямую
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main();
}
