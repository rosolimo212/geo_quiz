import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RoundConfigSchema,
  TargetSchema,
  createRoundPlan,
  estimateRoundDurationMs,
  isValidGeoPoint,
} from '@geo/shared';
import { geoContains, geoDistance } from 'd3-geo';
import { feature } from 'topojson-client';
import type { Topology } from 'topojson-specification';
import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { loadUnMembers } from '../scripts/build-content.js';
import {
  capitals,
  getDictionary,
  getRoundConfig,
  i18n,
  land110m,
  roundConfigs,
} from '../src/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CONTENT_ROOT = path.resolve(__dirname, '..');

// Малые островные государства, не имеющие собственного полигона в грубом масштабе 1:110m
const SMALL_ISLAND_CODES_110M = new Set<string>([
  'AG', 'BB', 'BH', 'CV', 'DM', 'FM', 'GD', 'GQ', 'KI', 'KM',
  'KN', 'LC', 'MH', 'MT', 'MU', 'MV', 'NR', 'PW', 'SC', 'ST',
  'TO', 'TV', 'VC', 'VU', 'WS',
]);

function flattenKeys(obj: Record<string, unknown>, prefix = ''): Map<string, unknown> {
  const result = new Map<string, unknown>();
  for (const [k, v] of Object.entries(obj)) {
    const keyPath = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      for (const [subK, subV] of flattenKeys(v as Record<string, unknown>, keyPath)) {
        result.set(subK, subV);
      }
    } else {
      result.set(keyPath, v);
    }
  }
  return result;
}

describe('Конфигурации раундов (rounds/*.yaml и roundConfigs)', () => {
  const roundsDir = path.join(CONTENT_ROOT, 'rounds');
  const yamlFiles = fs
    .readdirSync(roundsDir)
    .filter((f) => f.endsWith('.yaml') || f.endsWith('.yml'))
    .sort();

  it('все файлы rounds/*.yaml валидны по RoundConfigSchema и синхронизированы с data/rounds.json', () => {
    expect(yamlFiles.length).toBeGreaterThan(0);

    const fromYaml = yamlFiles.map((file) => {
      const raw = parseYaml(fs.readFileSync(path.join(roundsDir, file), 'utf8'));
      return RoundConfigSchema.parse(raw);
    });

    expect(roundConfigs).toEqual(fromYaml);
    expect(getRoundConfig('capitals').id).toBe('capitals');
  });

  it('инвариант длительности раунда: <= 7 минут (и MVP capitals ≈ 2 минуты)', () => {
    const maxAllowedMs = 7 * 60 * 1000;

    for (const config of roundConfigs) {
      const durationMs = estimateRoundDurationMs(config);
      expect(durationMs).toBeLessThanOrEqual(maxAllowedMs);
      expect(durationMs).toBeGreaterThan(0);
    }

    const mvpCapitals = getRoundConfig('capitals');
    expect(mvpCapitals.questionCount).toBe(12);
    expect(mvpCapitals.timeLimitMs).toBe(7000);

    const mvpDurationMs = estimateRoundDurationMs(mvpCapitals);
    // Ожидаемая длительность MVP: ~1.5 - 2.5 минуты
    expect(mvpDurationMs).toBeGreaterThanOrEqual(60_000);
    expect(mvpDurationMs).toBeLessThanOrEqual(150_000);
  });
});

describe('Датасет столиц (data/capitals.json)', () => {
  const unCodes = loadUnMembers(path.join(CONTENT_ROOT, 'un_members.yaml'));

  it('все коды из un_members.yaml (195 суверенных государств, включая NA и NO) присутствуют в capitals.json', () => {
    expect(unCodes.length).toBe(195);
    expect(new Set(unCodes).size).toBe(195);
    expect(unCodes).toContain('NA'); // Намибия не должна потеряться как null/NaN
    expect(unCodes).toContain('NO'); // Норвегия не должна потеряться как boolean false
    expect(unCodes).toContain('VA'); // Ватикан
    expect(unCodes).toContain('PS'); // Палестина

    expect(capitals.length).toBe(unCodes.length);

    const capitalCodes = new Set(capitals.map((c) => c.countryCode));
    for (const code of unCodes) {
      expect(capitalCodes.has(code), `Код ${code} отсутствует в capitals.json`).toBe(true);
    }
  });

  it('все цели проходят TargetSchema, имеют непустой name.en, валидные координаты и уникальные id / countryCode', () => {
    const ids = new Set<string>();
    const codes = new Set<string>();
    const capitalNamesEn = new Set<string>();
    let missingRuCount = 0;

    for (const target of capitals) {
      const parsed = TargetSchema.parse(target);
      expect(parsed.kind).toBe('capital');
      expect(parsed.name.en.trim().length).toBeGreaterThan(0);
      expect(parsed.countryName.en.trim().length).toBeGreaterThan(0);
      expect(isValidGeoPoint(parsed.point)).toBe(true);

      // Точка не должна быть вырожденным (0, 0) в Гвинейском заливе
      expect(Math.abs(parsed.point.lat) + Math.abs(parsed.point.lon)).toBeGreaterThan(0.1);

      expect(ids.has(parsed.id), `Дубликат id: ${parsed.id}`).toBe(false);
      ids.add(parsed.id);

      expect(codes.has(parsed.countryCode), `Дубликат countryCode: ${parsed.countryCode}`).toBe(
        false,
      );
      codes.add(parsed.countryCode);

      expect(
        capitalNamesEn.has(parsed.name.en),
        `Дубликат названия столицы: ${parsed.name.en}`,
      ).toBe(false);
      capitalNamesEn.add(parsed.name.en);

      if (!parsed.name.ru) {
        missingRuCount++;
      }
    }

    // По решению D16 в MVP названия столиц только на английском — фиксируем предупреждением, не ошибкой
    if (missingRuCount > 0) {
      console.warn(
        `[D16 info] У ${missingRuCount} из ${capitals.length} столиц пока не заполнено поле name.ru (используется fallback на name.en).`,
      );
    }

    // Особая проверка Намибии (NA -> Windhoek)
    const namibia = capitals.find((c) => c.countryCode === 'NA');
    expect(namibia).toBeDefined();
    expect(namibia?.name.en).toBe('Windhoek');
    expect(namibia?.countryName.en).toBe('Namibia');
  });

  it('RoundEngine успешно создаёт раунд из 12 вопросов по датасету capitals', () => {
    const config = getRoundConfig('capitals');
    const plan = createRoundPlan(config, capitals, 'stage-2-seed');
    expect(plan.questions).toHaveLength(12);
    const uniqueTargets = new Set(plan.questions.map((q) => q.targetId));
    expect(uniqueTargets.size).toBe(12);
  });
});

describe('Геометрия суши (data/land-110m.json) и инвариант «без границ»', () => {
  it('в land-110m.json присутствует только objects.land и нет никаких слоёв стран/границ', () => {
    expect(land110m.type).toBe('Topology');
    const objectKeys = Object.keys(land110m.objects);
    expect(objectKeys).toEqual(['land']);
    expect(objectKeys).not.toContain('countries');
    expect(objectKeys).not.toContain('borders');

    // Проверяем также исходный код пакета @geo/content на отсутствие countries-слоёв
    const indexSource = fs.readFileSync(path.join(CONTENT_ROOT, 'src', 'index.ts'), 'utf8');
    expect(indexSource).not.toMatch(/countries-\d+m/);
    expect(indexSource).not.toMatch(/from\s+['"](?:node:)?fs['"]/);
  });

  it('континентальные столицы лежат внутри полигона суши land-110m или в пределах береговой погрешности 110m', () => {
    const landFeature = feature(
      land110m as unknown as Topology,
      land110m.objects.land as unknown as Topology['objects'][string],
    );

    // Собираем все вершины береговой линии 110m для оценки расстояния у прибрежных столиц
    const vertices: Array<[number, number]> = [];
    function collectCoords(geom: unknown): void {
      if (!geom || typeof geom !== 'object') return;
      const g = geom as {
        type?: string;
        features?: unknown[];
        geometry?: unknown;
        coordinates?: unknown[];
      };
      if (g.type === 'FeatureCollection' && Array.isArray(g.features)) {
        g.features.forEach(collectCoords);
      } else if (g.type === 'Feature') {
        collectCoords(g.geometry);
      } else if (g.type === 'Polygon' && Array.isArray(g.coordinates)) {
        for (const ring of g.coordinates as number[][][]) {
          for (const pt of ring) {
            vertices.push([pt[0]!, pt[1]!]);
          }
        }
      } else if (g.type === 'MultiPolygon' && Array.isArray(g.coordinates)) {
        for (const poly of g.coordinates as number[][][][]) {
          for (const ring of poly) {
            for (const pt of ring) {
              vertices.push([pt[0]!, pt[1]!]);
            }
          }
        }
      }
    }
    collectCoords(landFeature);
    expect(vertices.length).toBeGreaterThan(1000);

    let strictlyInsideCount = 0;

    for (const cap of capitals) {
      const lonLat: [number, number] = [cap.point.lon, cap.point.lat];
      const inside = geoContains(landFeature as Parameters<typeof geoContains>[0], lonLat);
      if (inside) {
        strictlyInsideCount++;
        continue;
      }

      if (SMALL_ISLAND_CODES_110M.has(cap.countryCode)) {
        continue;
      }

      // Для прибрежных континентальных столиц (Дакар, Триполи, Монтевидео, Маскат и т.д.)
      // расстояние до ближайшей вершины полигона суши 110m не должно превышать 60 км
      let minRad = Number.POSITIVE_INFINITY;
      for (const v of vertices) {
        const rad = geoDistance(lonLat, v);
        if (rad < minRad) minRad = rad;
      }
      const distKm = minRad * 6371.0088;
      expect(
        distKm,
        `Континентальная столица ${cap.countryCode} (${cap.name.en}) слишком далеко от суши 110m: ${distKm.toFixed(1)} км`,
      ).toBeLessThanOrEqual(60);
    }

    // Подавляющее большинство столиц (>160 из 195) лежат строго внутри полигонов 110m
    expect(strictlyInsideCount).toBeGreaterThanOrEqual(160);
  });
});

describe('Локализация интерфейса (i18n/ru.json и i18n/en.json)', () => {
  it('словари ru и en имеют идентичный набор ключей и не содержат пустых строк', () => {
    const ruFlat = flattenKeys(i18n.ru as unknown as Record<string, unknown>);
    const enFlat = flattenKeys(i18n.en as unknown as Record<string, unknown>);

    const ruKeys = [...ruFlat.keys()].sort();
    const enKeys = [...enFlat.keys()].sort();

    expect(ruKeys.length).toBeGreaterThan(40);
    expect(ruKeys).toEqual(enKeys);

    for (const [key, val] of ruFlat) {
      expect(typeof val, `Ключ ru.${key} должен быть строкой`).toBe('string');
      expect((val as string).trim().length, `Ключ ru.${key} пуст`).toBeGreaterThan(0);
    }

    for (const [key, val] of enFlat) {
      expect(typeof val, `Ключ en.${key} должен быть строкой`).toBe('string');
      expect((val as string).trim().length, `Ключ en.${key} пуст`).toBeGreaterThan(0);
    }

    expect(getDictionary('ru').menu.quickPlay).toBe('Быстрая игра');
    expect(getDictionary('en').menu.quickPlay).toBe('Quick Play');
  });
});
