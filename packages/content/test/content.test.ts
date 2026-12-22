import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type CompiledPack,
  type GeoPoint,
  type PackConfig,
  QidSchema,
  RoundConfigSchema,
  TargetSchema,
  createRoundPlan,
  estimateRoundDurationMs,
  haversineKm,
  isPointInRegion,
  isValidGeoPoint,
} from '@geo/shared';
import { geoContains, geoDistance } from 'd3-geo';
import { feature } from 'topojson-client';
import type { Topology } from 'topojson-specification';
import { describe, expect, it } from 'vitest';
import { buildPack } from '../scripts/build-content.js';
import { listPackFiles, loadPackFile } from '../scripts/packs-lib.js';
import {
  capitals,
  findTarget,
  getDictionary,
  getPackTargets,
  getRoundConfig,
  i18n,
  lakes50m,
  land50m,
  packIds,
  packTargets,
  roundConfigs,
} from '../src/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CONTENT_ROOT = path.resolve(__dirname, '..');

// Допуск для прибрежных точек: до ближайшей вершины береговой линии не дальше 60 км
const COAST_TOLERANCE_KM = 60;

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

function featureFromLand(topo: Topology): ReturnType<typeof feature> {
  return feature(topo, topo.objects.land as unknown as Topology['objects'][string]);
}

function collectVertices(landFeature: unknown): Array<[number, number]> {
  const vertices: Array<[number, number]> = [];
  function collect(geom: unknown): void {
    if (!geom || typeof geom !== 'object') return;
    const g = geom as { type?: string; features?: unknown[]; geometry?: unknown; coordinates?: unknown };
    if (g.type === 'FeatureCollection' && Array.isArray(g.features)) g.features.forEach(collect);
    else if (g.type === 'Feature') collect(g.geometry);
    else if (g.type === 'Polygon') (g.coordinates as number[][][]).flat().forEach((p) => vertices.push([p[0]!, p[1]!]));
    else if (g.type === 'MultiPolygon')
      (g.coordinates as number[][][][]).flat(2).forEach((p) => vertices.push([p[0]!, p[1]!]));
  }
  collect(landFeature);
  return vertices;
}

const worldLandFeature = featureFromLand(land50m as unknown as Topology);
const worldLandVertices = collectVertices(worldLandFeature);

const regionLand = new Map<string, { feature: ReturnType<typeof feature>; vertices: Array<[number, number]> }>();
for (const region of ['europe', 'uefa', 'uk', 'usa', 'russia'] as const) {
  const topo = JSON.parse(
    fs.readFileSync(path.join(CONTENT_ROOT, 'data', 'maps', `${region}.json`), 'utf8'),
  ) as Topology;
  const landFeature = featureFromLand(topo);
  regionLand.set(region, { feature: landFeature, vertices: collectVertices(landFeature) });
}

function landDistanceKm(point: GeoPoint, region: string | undefined): number {
  const lonLat: [number, number] = [point.lon, point.lat];
  const mask = region && region !== 'world' ? regionLand.get(region) : undefined;
  const landFeature = mask?.feature ?? worldLandFeature;
  const landVertices = mask?.vertices ?? worldLandVertices;
  if (geoContains(landFeature as Parameters<typeof geoContains>[0], lonLat)) return 0;
  let minRad = Number.POSITIVE_INFINITY;
  for (const v of landVertices) minRad = Math.min(minRad, geoDistance(lonLat, v));
  return minRad * 6371.0088;
}

const packFiles = listPackFiles();
const packs: PackConfig[] = packFiles.map((f) => loadPackFile(f));
const compiled = new Map<string, CompiledPack>(packs.map((p) => [p.id, buildPack(p)]));

describe('Паки (packs/*.yaml) и собранные данные', () => {
  it('есть хотя бы один пак, все YAML валидны и id совпадает с именем файла', () => {
    expect(packFiles.length).toBeGreaterThan(0);
    expect(packs.map((p) => `${p.id}.yaml`)).toEqual(packFiles);
  });

  it('у каждого пака есть кэш Wikidata, а data/ синхронизирована с YAML + кэшем', () => {
    for (const pack of packs) {
      const result = compiled.get(pack.id)!;
      expect(getPackTargets(pack.id), `data/packs/${pack.id}.json устарел — npm run build:content`).toEqual(
        result.targets,
      );
      expect(getRoundConfig(pack.id)).toEqual(result.config);
    }
    expect(roundConfigs.map((c) => c.id)).toEqual(packs.map((p) => p.id));
    expect(Object.keys(packTargets).sort()).toEqual([...packIds].sort());
    for (const config of roundConfigs) RoundConfigSchema.parse(config);
  });

  it('инвариант длительности раунда: <= 7 минут', () => {
    for (const config of roundConfigs) {
      const durationMs = estimateRoundDurationMs(config);
      expect(durationMs).toBeGreaterThan(0);
      expect(durationMs).toBeLessThanOrEqual(7 * 60 * 1000);
    }
  });

  describe.each(packs.map((p) => [p.id, p] as const))('пак %s', (packId, pack) => {
    const targets = getPackTargets(packId);
    const config = getRoundConfig(packId);
    const allowOcean = new Set(compiled.get(packId)!.allowOceanIds);

    it('целей >= 2 × questionCount, в tier 1 и в tiers 2–3 не меньше 12 (режимы easy и hard)', () => {
      expect(targets.length).toBeGreaterThanOrEqual(2 * config.questionCount);
      expect(targets.filter((t) => t.tier === 1).length).toBeGreaterThanOrEqual(Math.max(12, config.questionCount));
      expect(targets.filter((t) => t.tier !== 1).length).toBeGreaterThanOrEqual(Math.max(12, config.questionCount));
    });

    it('каждая цель валидна: en+ru у названия и страны, уникальные id и QID, точка в регионе пака', () => {
      const ids = new Set<string>();
      const qids = new Set<string>();
      for (const t of targets) {
        TargetSchema.parse(t);
        expect(t.kind).toBe(pack.kind);
        for (const text of [t.name, t.countryName, t.hint, t.place]) {
          if (!text) continue;
          expect(text.en.trim().length, `${t.id}: пустой en`).toBeGreaterThan(0);
          expect(text.ru?.trim().length ?? 0, `${t.id}: нет ru`).toBeGreaterThan(0);
        }
        expect(ids.has(t.id), `дубликат id ${t.id}`).toBe(false);
        ids.add(t.id);
        if (t.qid) {
          expect(QidSchema.safeParse(t.qid).success, `${t.id}: плохой QID ${t.qid}`).toBe(true);
          expect(qids.has(t.qid), `дубликат QID ${t.qid}`).toBe(false);
          qids.add(t.qid);
        }
        expect(isValidGeoPoint(t.point)).toBe(true);
        expect(Math.abs(t.point.lat) + Math.abs(t.point.lon)).toBeGreaterThan(0.1);
        expect(isPointInRegion(t.point, pack.region), `${t.id} вне региона ${pack.region}`).toBe(true);
      }
    });

    it('точки на суше карты региона (с допуском у берега), кроме разрешённых allowOcean', () => {
      for (const t of targets) {
        if (allowOcean.has(t.id)) continue;
        const km = landDistanceKm(t.point, pack.region);
        expect(km, `${t.id} (${t.name.en}) в ${km.toFixed(0)} км от суши`).toBeLessThanOrEqual(
          COAST_TOLERANCE_KM,
        );
      }
    });

    it('RoundEngine собирает раунд без повторов', () => {
      const plan = createRoundPlan(config, targets, `truth-${packId}`);
      expect(plan.questions).toHaveLength(config.questionCount);
      expect(new Set(plan.questions.map((q) => q.targetId)).size).toBe(config.questionCount);
      expect(plan.task).toEqual(pack.task);
      expect(plan.region).toBe(pack.region);
    });
  });
});

describe('Пак capitals: правда о столицах', () => {
  const near = (id: string, lat: number, lon: number, km = 30) => {
    const t = findTarget('capitals', id);
    expect(t, id).toBeDefined();
    expect(haversineKm(t!.point, { lat, lon }), `${id} далеко от ожидаемой точки`).toBeLessThanOrEqual(km);
    return t!;
  };

  it('ровно 195 государств (193 члена ООН + Ватикан и Палестина), id = cap-<код>', () => {
    expect(capitals).toBe(getPackTargets('capitals'));
    expect(capitals).toHaveLength(195);
    const codes = new Set(capitals.map((c) => c.countryCode));
    expect(codes.size).toBe(195);
    for (const code of ['NA', 'NO', 'VA', 'PS', 'RU', 'US']) expect(codes.has(code), code).toBe(true);
    for (const c of capitals) expect(c.id).toBe(`cap-${c.countryCode.toLowerCase()}`);
    const continents = new Set(capitals.map((c) => c.continent));
    expect([...continents].sort()).toEqual(['Africa', 'Asia', 'Europe', 'North America', 'Oceania', 'South America']);
  });

  it('точечные проверки столиц и спорных решений', () => {
    expect(near('cap-ru', 55.75, 37.62).name).toEqual({ en: 'Moscow', ru: 'Москва' });
    expect(near('cap-au', -35.28, 149.13).name.en).toBe('Canberra');
    expect(near('cap-br', -15.79, -47.88).name.en).toBe('Brasília');
    expect(near('cap-tr', 39.93, 32.86).name.en).toBe('Ankara');
    expect(near('cap-ps', 31.9, 35.2).name).toEqual({ en: 'Ramallah', ru: 'Рамалла' });
    expect(near('cap-mm', 19.76, 96.08).name.en).toBe('Naypyidaw');
    expect(near('cap-tz', -6.17, 35.74).name.en).toBe('Dodoma');
    expect(near('cap-bi', -3.43, 29.93).name.en).toBe('Gitega');
    expect(near('cap-ki', 1.33, 172.98).countryName.en).toBe('Kiribati');
    expect(near('cap-za', -25.75, 28.19).name.en).toBe('Pretoria');
    expect(near('cap-bo', -19.05, -65.26).name.en).toBe('Sucre');
    expect(near('cap-nl', 52.37, 4.9).countryName).toEqual({ en: 'Netherlands', ru: 'Нидерланды' });
    expect(near('cap-my', 3.15, 101.69).name.en).toBe('Kuala Lumpur');
    expect(near('cap-na', -22.57, 17.08).name.en).toBe('Windhoek');
    expect(findTarget('capitals', 'cap-sz')?.countryName.en).toBe('Eswatini');
    expect(findTarget('capitals', 'cap-mk')?.countryName.en).toBe('North Macedonia');
    expect(findTarget('capitals', 'cap-cn')?.countryName.en).toBe('China');
  });

  it('у каждой столицы своё уникальное название', () => {
    const names = capitals.map((c) => c.name.en);
    expect(new Set(names).size).toBe(names.length);
  });

  it('карточка фактов: страна у всех, население почти у всех, местное имя где оно отличается', () => {
    for (const c of capitals) {
      expect(c.facts?.some((f) => f.type === 'country'), c.id).toBe(true);
    }
    const withPop = capitals.filter((c) => c.facts?.some((f) => f.type === 'population'));
    expect(withPop.length).toBeGreaterThanOrEqual(190);
    const moscow = findTarget('capitals', 'cap-ru');
    expect(moscow?.facts?.some((f) => f.type === 'population')).toBe(true);
    const abuDhabi = findTarget('capitals', 'cap-ae');
    expect(abuDhabi?.facts?.some((f) => f.type === 'nativeName')).toBe(true);
    const withNative = capitals.filter((c) => c.facts?.some((f) => f.type === 'nativeName'));
    expect(withNative.length).toBeGreaterThanOrEqual(80);
  });
});

function expectNear(packId: string, id: string, lat: number, lon: number, km: number) {
  const t = findTarget(packId, id);
  expect(t, `${packId}/${id}`).toBeDefined();
  expect(haversineKm(t!.point, { lat, lon }), `${packId}/${id} далеко от ожидаемой точки`).toBeLessThanOrEqual(km);
  return t!;
}

// Товарные знаки турниров и рейтингов в текстах, которые видит игрок, не используем (D27)
const TRADEMARKS = /uefa|champions|лиг[аи] чемпионов|forbes|форбс/i;

describe('Паки: без товарных знаков в названиях и заданиях', () => {
  it('title / description / task ни одного пака не содержат товарных знаков', () => {
    for (const config of roundConfigs) {
      for (const text of [config.title, config.description, config.task]) {
        if (!text) continue;
        for (const s of Object.values(text)) expect(s, config.id).not.toMatch(TRADEMARKS);
      }
    }
  });
});

describe('Пак europe-landmarks: правда о достопримечательностях', () => {
  const targets = getPackTargets('europe-landmarks');

  it('около 100 объектов, в вопросе нет ни города, ни страны (D45)', () => {
    expect(targets.length).toBeGreaterThanOrEqual(60);
    expect(targets.length).toBeLessThanOrEqual(100);
    const plan = createRoundPlan(getRoundConfig('europe-landmarks'), targets, 'landmark-no-place');
    for (const t of targets) {
      expect(t.hint, t.id).toBeUndefined();
      const countryFact = t.facts?.find((f) => f.type === 'country');
      expect(countryFact, t.id).toBeDefined();
    }
    for (const q of plan.questions) {
      expect(q.hint, q.targetId).toBeUndefined();
    }
    expect(findTarget('europe-landmarks', 'lm-q12506')?.hint).toBeUndefined();
    expect(findTarget('europe-landmarks', 'lm-q39671')?.hint).toBeUndefined();
    expect(findTarget('europe-landmarks', 'lm-q131013')?.hint).toBeUndefined();
  });

  it('точечные проверки координат и названий', () => {
    expect(expectNear('europe-landmarks', 'lm-q243', 48.858, 2.294, 1).name).toEqual({
      en: 'Eiffel Tower',
      ru: 'Эйфелева башня',
    });
    expect(expectNear('europe-landmarks', 'lm-q10285', 41.89, 12.492, 1).name.en).toBe('Colosseum');
    expect(expectNear('europe-landmarks', 'lm-q48435', 41.404, 2.174, 1).name.en).toBe('Sagrada Família');
    expect(expectNear('europe-landmarks', 'lm-q131013', 37.972, 23.726, 1).countryCode).toBe('GR');
    expect(expectNear('europe-landmarks', 'lm-q12506', 41.008, 28.98, 1).hint).toBeUndefined();
    expect(expectNear('europe-landmarks', 'lm-q41225', 51.5, -0.125, 1).countryCode).toBe('GB');
    expect(expectNear('europe-landmarks', 'lm-q133274', 55.752, 37.618, 1).countryCode).toBe('RU');
    expect(expectNear('europe-landmarks', 'lm-q39671', 51.179, -1.826, 1).hint).toBeUndefined();
    expect(expectNear('europe-landmarks', 'lm-q180901', 50.895, 4.341, 1).name).toEqual({ en: 'Atomium', ru: 'Атомиум' });
    expect(expectNear('europe-landmarks', 'lm-q190804', 52.36, 4.885, 1).countryName.en).toBe('Netherlands');
    expect(expectNear('europe-landmarks', 'lm-q1374', 45.976, 7.659, 2).countryCode).toBe('CH');
    expect(expectNear('europe-landmarks', 'lm-q18820', 50.054, 19.937, 1).name.ru).toBe('Вавельский замок');
  });

  it('карточка фактов: краткая характеристика, у арки в Париже — стиль и год', () => {
    for (const t of targets) {
      const blurb = t.facts?.find((f) => f.type === 'blurb');
      expect(blurb && blurb.type === 'blurb' ? blurb.value.en.trim().length : 0, t.id).toBeGreaterThan(8);
    }
    const arc = findTarget('europe-landmarks', 'lm-q64436');
    const blurb = arc?.facts?.find((f) => f.type === 'blurb');
    expect(blurb && blurb.type === 'blurb' ? blurb.value.en : '').toMatch(/Paris|triumphal/i);
    expect(blurb && blurb.type === 'blurb' ? blurb.value.ru : '').toMatch(/Париж/);
    const style = arc?.facts?.find((f) => f.type === 'style');
    expect(style && style.type === 'style' ? style.value.en : '').toMatch(/Neoclassical/i);
    const built = arc?.facts?.find((f) => f.type === 'built');
    expect(built && built.type === 'built' ? built.year : 0).toBe(1836);
    expect(arc?.facts?.[0]?.type).toBe('blurb');
    const olympus = findTarget('europe-landmarks', 'lm-q80344');
    expect(olympus?.facts?.some((f) => f.type === 'built')).toBe(false);
    const plitvice = findTarget('europe-landmarks', 'lm-q189849');
    expect(plitvice?.facts?.some((f) => f.type === 'built')).toBe(false);
    const stonehenge = findTarget('europe-landmarks', 'lm-q39671');
    expect(stonehenge?.facts?.some((f) => f.type === 'style')).toBe(false);
  });

  it('характеристики RU/EN равнозначны и без обрезанных энциклопедических фраз', () => {
    const blurbOf = (id: string) => {
      const fact = findTarget('europe-landmarks', id)?.facts?.find((f) => f.type === 'blurb');
      expect(fact?.type).toBe('blurb');
      if (!fact || fact.type !== 'blurb') return { en: '', ru: '' };
      return { en: fact.value.en, ru: fact.value.ru ?? '' };
    };
    for (const t of targets) {
      const blurb = t.facts?.find((f) => f.type === 'blurb');
      const ru = blurb && blurb.type === 'blurb' ? (blurb.value.ru ?? '') : '';
      expect(ru.length, t.id).toBeGreaterThan(8);
      expect(ru, t.id).not.toMatch(/является$/);
      expect(ru, t.id).not.toMatch(/Ревеле/);
      expect(ru, t.id).not.toMatch(/цитадел/i);
      const en = blurb && blurb.type === 'blurb' ? blurb.value.en : '';
      expect(en, t.id).not.toMatch(/citadel/i);
      expect(en, t.id).not.toMatch(/Vers-Po/);
    }
    expect(blurbOf('lm-q131013').ru).toMatch(/Акропол/);
    expect(blurbOf('lm-q1374').ru).toMatch(/4478|4.?478/);
    expect(blurbOf('lm-q1374').en).toMatch(/4478|4,?478/);
    expect(blurbOf('lm-q215003').ru).toMatch(/укрепл|крепост/i);
    expect(blurbOf('lm-q215003').en.length).toBeLessThan(80);
    expect(blurbOf('lm-q244947').ru).toMatch(/Сегови/);
    expect(blurbOf('lm-q244947').ru.length).toBeLessThan(80);
    expect(blurbOf('lm-q205367').ru).toMatch(/Шамбор|Франц/);
    expect(blurbOf('lm-q243').ru).toMatch(/Эйфел|башн/i);
    expect(blurbOf('lm-q904057').ru).toMatch(/Таллин/);
    expect(blurbOf('lm-q477462').en).not.toMatch(/museum in Russia/i);
    expect(blurbOf('lm-q477462').ru).toMatch(/Киж/);
    expect(blurbOf('lm-q193989').ru.length).toBeLessThan(40);
    expect(blurbOf('lm-q189764').en).toMatch(/Gardon|aqueduct/i);
    expect(blurbOf('lm-q33200').ru).toMatch(/Кордов/);
    expect(blurbOf('lm-q164150').en).toMatch(/Bucharest|parliament/i);
  });

  it('нет двух объектов в одной точке (дубли одного места)', () => {
    for (let i = 0; i < targets.length; i++) {
      for (let j = i + 1; j < targets.length; j++) {
        const km = haversineKm(targets[i]!.point, targets[j]!.point);
        expect(km, `${targets[i]!.id} и ${targets[j]!.id} в ${km.toFixed(2)} км`).toBeGreaterThan(0.3);
      }
    }
  });
});

describe('Пак club-stadiums: правда о стадионах сезона 2025/26', () => {
  const targets = getPackTargets('club-stadiums');

  it('ровно 36 стадионов, вопрос — название стадиона, без города, клуба и страны в подсказке', () => {
    expect(targets).toHaveLength(36);
    for (const t of targets) {
      expect(t.place, t.id).toBeUndefined();
      expect(t.hint, t.id).toBeUndefined();
      expect(t.name.en.toLowerCase(), t.id).not.toMatch(/liverpool|barcelona|real madrid/);
    }
    const plan = createRoundPlan(getRoundConfig('club-stadiums'), targets, 'stadium-no-country');
    for (const q of plan.questions) {
      expect(q.hint, q.targetId).toBeUndefined();
    }
    const capitalPlan = createRoundPlan(getRoundConfig('capitals'), getPackTargets('capitals'), 'capital-country');
    expect(capitalPlan.questions[0]?.hint?.en).toBeTruthy();
    const countries = new Set(targets.map((t) => t.countryCode));
    for (const code of ['GB', 'ES', 'DE', 'IT', 'FR', 'KZ', 'AZ', 'CY', 'NO']) expect(countries.has(code), code).toBe(true);
  });

  it('точечные проверки стадионов', () => {
    const anfield = expectNear('club-stadiums', 'stadium-q45671', 53.4308, -2.9608, 1);
    expect(anfield.name.en).toMatch(/Anfield/);
    expect(expectNear('club-stadiums', 'stadium-q164027', 40.453, -3.688, 1).name.en).toBe('Santiago Bernabéu Stadium');
    expect(expectNear('club-stadiums', 'stadium-q159848', 41.381, 2.123, 1).name.en).toMatch(/Camp Nou/);
    expect(expectNear('club-stadiums', 'stadium-q127429', 48.219, 11.625, 1).name.en).toMatch(/Allianz Arena/);
    const central = expectNear('club-stadiums', 'stadium-q190788', 43.238, 76.924, 2);
    expect(central.countryCode).toBe('KZ');
    const baku = expectNear('club-stadiums', 'stadium-q18126330', 40.42, 50.0, 5);
    expect(baku.countryCode).toBe('AZ');
    expect(expectNear('club-stadiums', 'stadium-q207109', 52.314, 4.942, 1).countryName.en).toBe('Netherlands');
    const sanSiro = findTarget('club-stadiums', 'stadium-q133566');
    expect(sanSiro?.name.en).toMatch(/San Siro/);
    const teams = sanSiro?.facts?.find((f) => f.type === 'homeTeams');
    expect(teams && teams.type === 'homeTeams' ? teams.value.map((v) => v.en).join(' ') : '').toMatch(/Inter/);
    expect(teams && teams.type === 'homeTeams' ? teams.value.map((v) => v.en).join(' ') : '').toMatch(/Milan/);
    const capacity = anfield.facts?.find((f) => f.type === 'capacity');
    expect(capacity && capacity.type === 'capacity' ? capacity.value : 0).toBeGreaterThan(10000);
  });

  it('в карточке стадиона — клубы и вместимость, без сборных и резерва', () => {
    for (const t of targets) {
      const teams = t.facts?.find((f) => f.type === 'homeTeams');
      const capacity = t.facts?.find((f) => f.type === 'capacity');
      expect(teams, `${t.id}: нет команд`).toBeDefined();
      expect(capacity && capacity.type === 'capacity' ? capacity.value : 0, t.id).toBeGreaterThan(1000);
      const names = teams && teams.type === 'homeTeams' ? teams.value.map((v) => `${v.en} ${v.ru ?? ''}`).join(' | ') : '';
      expect(names, t.id).not.toMatch(/national|сборн|\bII\b|\sB$|W\.F\.C|Development Squad|Academy/i);
    }
    const parken = findTarget('club-stadiums', 'stadium-q33003');
    const parkenTeams = parken?.facts?.find((f) => f.type === 'homeTeams');
    expect(parkenTeams && parkenTeams.type === 'homeTeams' ? parkenTeams.value.map((v) => v.en).join(' ') : '').toMatch(
      /Copenhagen/,
    );
  });
});

describe('Пак billionaire-birthplaces: правда о местах рождения', () => {
  const targets = getPackTargets('billionaire-birthplaces');

  it('около 100 человек; у каждого место рождения (place) и подсказка, которая не выдаёт ответ', () => {
    expect(targets.length).toBeGreaterThanOrEqual(90);
    expect(targets.length).toBeLessThanOrEqual(100);
    for (const t of targets) {
      expect(t.id).toBe(`rich-${t.qid!.toLowerCase()}`);
      expect(t.place, t.id).toBeDefined();
      // Без подсказки игра показала бы страну рождения — человек из новой выгрузки должен попасть в таблицу подсказок
      expect(t.hint, `${t.id} (${t.name.en}): нет подсказки — добавьте в таблицу ?hintItem в паке`).toBeDefined();
      expect(t.hint!.en, t.id).not.toBe(t.place!.en);
    }
  });

  it('точечные проверки известных людей', () => {
    const musk = expectNear('billionaire-birthplaces', 'rich-q317521', -25.746, 28.188, 15);
    expect(musk.place?.en).toBe('Pretoria');
    expect(musk.countryCode).toBe('ZA');
    expect(expectNear('billionaire-birthplaces', 'rich-q312556', 35.084, -106.65, 20).place?.en).toBe('Albuquerque');
    expect(expectNear('billionaire-birthplaces', 'rich-q5284', 47.606, -122.332, 20).place?.en).toBe('Seattle');
    expect(expectNear('billionaire-birthplaces', 'rich-q92764', 55.75, 37.62, 30).place?.en).toBe('Moscow');
    expect(expectNear('billionaire-birthplaces', 'rich-q32055', 50.69, 3.18, 15).place?.en).toBe('Roubaix');
    expect(expectNear('billionaire-birthplaces', 'rich-q305177', 22.99, 120.185, 15).place?.en).toBe('Tainan');
    expect(expectNear('billionaire-birthplaces', 'rich-q298547', 12.8, 45.03, 30).countryCode).toBe('YE');
    // Современная страна места рождения, а не СССР
    expect(expectNear('billionaire-birthplaces', 'rich-q732142', 49.84, 24.03, 15).countryCode).toBe('UA');
    expect(findTarget('billionaire-birthplaces', 'rich-q36215')?.place?.en).toBe('White Plains');
    const muskWorth = musk.facts?.find((f) => f.type === 'netWorth');
    expect(muskWorth && muskWorth.type === 'netWorth' ? muskWorth.usd : 0).toBeGreaterThan(1_000_000_000);
  });

  it('у каждого человека есть оценка состояния; основание компаний — где Wikidata знает', () => {
    for (const t of targets) {
      expect(t.facts?.some((f) => f.type === 'netWorth'), t.id).toBe(true);
    }
    const withFounded = targets.filter((t) => t.facts?.some((f) => f.type === 'founded'));
    expect(withFounded.length).toBeGreaterThanOrEqual(50);
  });

  it('исключённые и умершие не попадают в пак', () => {
    // Hui Ka Yan — exclude; Warren Buffett умер 2026-12-01 (P570 в Wikidata)
    expect(findTarget('billionaire-birthplaces', 'rich-q1454895')).toBeUndefined();
    expect(findTarget('billionaire-birthplaces', 'rich-q47213')).toBeUndefined();
  });
});

describe('Пак historical-battles: правда об исторических битвах', () => {
  const targets = getPackTargets('historical-battles');

  it('вопрос — название и год, без страны; у каждой цели карточка с датой, сторонами, полководцами и победителем', () => {
    expect(targets.length).toBeGreaterThanOrEqual(24);
    const plan = createRoundPlan(getRoundConfig('historical-battles'), targets, 'battle-year-hint');
    for (const q of plan.questions) {
      expect(q.hint?.en, q.targetId).toMatch(/\d/);
      expect(q.hint?.en, q.targetId).not.toMatch(/Ukraine|Belgium|France|Russia|Greece/i);
    }
    for (const t of targets) {
      expect(t.id).toBe(`battle-${t.qid!.toLowerCase()}`);
      expect(t.hint?.en, t.id).toBeTruthy();
      expect(t.hint?.ru, t.id).toBeTruthy();
      const types = new Set((t.facts ?? []).map((f) => f.type));
      expect(types.has('battleDate'), `${t.id}: нет даты`).toBe(true);
      expect(types.has('belligerents'), `${t.id}: нет сторон`).toBe(true);
      expect(types.has('commanders'), `${t.id}: нет полководцев`).toBe(true);
      expect(types.has('victor'), `${t.id}: нет победителя`).toBe(true);
      const sides = t.facts?.find((f) => f.type === 'belligerents');
      const commanders = t.facts?.find((f) => f.type === 'commanders');
      expect(sides && sides.type === 'belligerents' ? sides.value.length : 0, t.id).toBeLessThanOrEqual(4);
      expect(commanders && commanders.type === 'commanders' ? commanders.value.length : 0, t.id).toBeLessThanOrEqual(4);
    }
  });

  it('точечные проверки знаменитых битв', () => {
    const kalka = expectNear('historical-battles', 'battle-q570204', 47.25, 37.5, 40);
    expect(kalka.name).toEqual({ en: 'Battle of the Kalka River', ru: 'Битва на реке Калке' });
    expect(kalka.hint).toEqual({ en: '1223', ru: '1223' });
    const waterloo = expectNear('historical-battles', 'battle-q48314', 50.68, 4.41, 15);
    expect(waterloo.name.en).toBe('Battle of Waterloo');
    expect(waterloo.hint?.en).toBe('1815');
    const marathon = expectNear('historical-battles', 'battle-q31900', 38.12, 23.98, 20);
    expect(marathon.hint).toEqual({ en: '490 BC', ru: '490 до н. э.' });
    const quebec = expectNear('historical-battles', 'battle-q311726', 46.80, -71.22, 15);
    expect(quebec.hint?.en).toBe('1759');
    expect(findTarget('historical-battles', 'battle-q1840117')).toBeUndefined();
    const jutland = findTarget('historical-battles', 'battle-q156554');
    const victor = jutland?.facts?.find((f) => f.type === 'victor');
    expect(victor && victor.type === 'victor' ? victor.indecisive : false).toBe(true);
    const okinawa = findTarget('historical-battles', 'battle-q192660');
    const sides = okinawa?.facts?.find((f) => f.type === 'belligerents');
    const sideNames = sides && sides.type === 'belligerents' ? sides.value.map((v) => v.en).join(' ') : '';
    expect(sideNames).not.toMatch(/Yeager|Eren/i);
  });
});

describe('Геометрия карт и инвариант «без границ»', () => {
  it('мир: land-50m содержит только сушу, lakes-50m — только озёра', () => {
    expect(land50m.type).toBe('Topology');
    expect(Object.keys(land50m.objects)).toEqual(['land']);
    expect(lakes50m.type).toBe('Topology');
    expect(Object.keys(lakes50m.objects)).toEqual(['lakes']);
    expect(worldLandVertices.length).toBeGreaterThan(10000);

    const indexSource = fs.readFileSync(path.join(CONTENT_ROOT, 'src', 'index.ts'), 'utf8');
    expect(indexSource).not.toMatch(/countries-\d+m/);
    expect(indexSource).not.toMatch(/from\s+['"](?:node:)?fs['"]/);
    for (const file of fs.readdirSync(path.join(CONTENT_ROOT, 'scripts'))) {
      const src = fs.readFileSync(path.join(CONTENT_ROOT, 'scripts', file), 'utf8');
      expect(src, file).not.toMatch(/countries-\d+m/);
    }
  });

  it('регионы 10m содержат только land и lakes, без слоёв стран', () => {
    for (const region of ['europe', 'uefa', 'uk', 'usa', 'russia'] as const) {
      const topo = JSON.parse(
        fs.readFileSync(path.join(CONTENT_ROOT, 'data', 'maps', `${region}.json`), 'utf8'),
      ) as Topology;
      expect(topo.type).toBe('Topology');
      expect(Object.keys(topo.objects).sort()).toEqual(['lakes', 'land']);
      expect(regionLand.get(region)!.vertices.length).toBeGreaterThan(500);
    }
  });

  it('обрезанная Европа не считает Токио сушей, Великобритания содержит Лондон', () => {
    expect(geoContains(regionLand.get('europe')!.feature as Parameters<typeof geoContains>[0], [139.65, 35.68])).toBe(
      false,
    );
    expect(geoContains(regionLand.get('uk')!.feature as Parameters<typeof geoContains>[0], [-0.12, 51.5])).toBe(true);
    expect(geoContains(regionLand.get('russia')!.feature as Parameters<typeof geoContains>[0], [-173.23, 64.42])).toBe(
      true,
    );
    expect(geoContains(regionLand.get('russia')!.feature as Parameters<typeof geoContains>[0], [2.35, 48.85])).toBe(
      false,
    );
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
