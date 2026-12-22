// @vitest-environment jsdom
// Unit-тесты рендерера карты мира, проекций и жёсткого инварианта «без государственных границ».

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { GeoPoint, ProjectionName } from '@geo/shared';
import { describe, expect, it, vi } from 'vitest';
import { MapRenderer } from '../src/map/MapRenderer.js';
import { MAP_PALETTES, getMapPalette } from '../src/map/palettes.js';
import { buildRegionFrame, createMapProjection } from '../src/map/projections.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../..');

const PROJECTIONS: ProjectionName[] = ['naturalEarth1', 'equirectangular', 'robinson'];

const SAMPLE_POINTS: Array<{ name: string; geo: GeoPoint }> = [
  { name: 'Москва', geo: { lat: 55.7558, lon: 37.6173 } },
  { name: 'Лондон', geo: { lat: 51.5074, lon: -0.1278 } },
  { name: 'Токио', geo: { lat: 35.6762, lon: 139.6503 } },
  { name: 'Вашингтон', geo: { lat: 38.9072, lon: -77.0369 } },
  { name: 'Канберра', geo: { lat: -35.2809, lon: 149.13 } },
  { name: 'Буэнос-Айрес', geo: { lat: -34.6037, lon: -58.3816 } },
  { name: 'Каир', geo: { lat: 30.0444, lon: 31.2357 } },
  { name: 'Экватор (0, 0)', geo: { lat: 0, lon: 0 } },
];

function collectSourceFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(fullPath));
    } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

describe('Проекции карты (projections.ts)', () => {
  for (const projName of PROJECTIONS) {
    it(`roundtrip toGeo(toPx(geo)) ≈ geo и toPx(toGeo(px)) ≈ px для проекции ${projName}`, () => {
      const adapter = createMapProjection(projName, 800, 400);

      for (const { name, geo } of SAMPLE_POINTS) {
        const px = adapter.toPx(geo);
        expect(px, `${projName}: toPx вернул null для ${name}`).not.toBeNull();
        expect(px!.x).toBeGreaterThanOrEqual(0);
        expect(px!.x).toBeLessThanOrEqual(800);
        expect(px!.y).toBeGreaterThanOrEqual(0);
        expect(px!.y).toBeLessThanOrEqual(400);

        const roundtripGeo = adapter.toGeo(px!);
        expect(roundtripGeo, `${projName}: toGeo вернул null для ${name}`).not.toBeNull();
        expect(Math.abs(roundtripGeo!.lat - geo.lat)).toBeLessThan(0.05);
        expect(Math.abs(roundtripGeo!.lon - geo.lon)).toBeLessThan(0.05);
      }

      // Обратный roundtrip из центра карты (400, 200)
      const centerPx = { x: 400, y: 200 };
      const centerGeo = adapter.toGeo(centerPx);
      expect(centerGeo).not.toBeNull();
      const roundtripPx = adapter.toPx(centerGeo!);
      expect(roundtripPx).not.toBeNull();
      expect(Math.abs(roundtripPx!.x - centerPx.x)).toBeLessThan(0.5);
      expect(Math.abs(roundtripPx!.y - centerPx.y)).toBeLessThan(0.5);
    });
  }

  it('корректно отсекает невалидные координаты и точки вне сферы', () => {
    const adapter = createMapProjection('naturalEarth1', 800, 400);
    expect(adapter.toPx({ lat: 95, lon: 0 })).toBeNull();
    expect(adapter.toPx({ lat: 0, lon: 195 })).toBeNull();
    expect(adapter.toGeo({ x: -5000, y: -5000 })).toBeNull();
    expect(adapter.toGeo({ x: Number.NaN, y: 100 })).toBeNull();
  });
});

describe('Региональные карты (D26): europe и uefa', () => {
  const REGION_POINTS: Record<'europe' | 'uefa', Array<{ name: string; geo: GeoPoint }>> = {
    europe: [
      { name: 'Париж', geo: { lat: 48.8566, lon: 2.3522 } },
      { name: 'Рейкьявик', geo: { lat: 64.1466, lon: -21.9426 } },
      { name: 'Лиссабон', geo: { lat: 38.7223, lon: -9.1393 } },
      { name: 'Москва', geo: { lat: 55.7558, lon: 37.6173 } },
      { name: 'Никосия', geo: { lat: 35.1856, lon: 33.3823 } },
      { name: 'Баку', geo: { lat: 40.4093, lon: 49.8671 } },
      { name: 'Хельсинки', geo: { lat: 60.1699, lon: 24.9384 } },
    ],
    uefa: [
      { name: 'Париж', geo: { lat: 48.8566, lon: 2.3522 } },
      { name: 'Рейкьявик', geo: { lat: 64.1466, lon: -21.9426 } },
      { name: 'Баку', geo: { lat: 40.4093, lon: 49.8671 } },
      { name: 'Алматы', geo: { lat: 43.222, lon: 76.8512 } },
      { name: 'Лиссабон', geo: { lat: 38.7223, lon: -9.1393 } },
      { name: 'Никосия', geo: { lat: 35.1856, lon: 33.3823 } },
    ],
  };

  it('карта мира и региона вписываются в реальный размер контейнера 844×346 (D32)', () => {
    const makeContainer = () => {
      const el = document.createElement('div');
      Object.defineProperty(el, 'clientWidth', { configurable: true, value: 844 });
      Object.defineProperty(el, 'clientHeight', { configurable: true, value: 346 });
      return el;
    };
    const style = { projection: 'naturalEarth1' as const, palette: 'midnight' as const };

    for (const region of ['world', 'europe'] as const) {
      const container = makeContainer();
      const map = MapRenderer.render(container, style, { region });
      const svg = container.querySelector('svg')!;
      expect(svg.getAttribute('viewBox')).toBe('0 0 844 346');
      expect(svg.getAttribute('width')).toBe('844');
      expect(svg.getAttribute('height')).toBe('346');
      expect(container.querySelector('[data-layer="sphere"]')!.getAttribute('d')!.length).toBeGreaterThan(10);
      const paris = { lat: 48.8566, lon: 2.3522 };
      const px = map.toPx(paris)!;
      expect(px.x).toBeGreaterThan(0);
      expect(px.x).toBeLessThan(844);
      const back = map.toGeo(px)!;
      expect(Math.abs(back.lat - paris.lat)).toBeLessThan(0.01);
      expect(Math.abs(back.lon - paris.lon)).toBeLessThan(0.01);
      map.destroy();
    }
  });

  it('проекция вписывается в разные пропорции контейнера: 21:9, 16:9, 4:3 и почти квадрат', () => {
    const sizes: Array<[number, number]> = [
      [960, 412],
      [844, 390],
      [1024, 768],
      [884, 1104],
    ];
    const paris = { lat: 48.8566, lon: 2.3522 };
    for (const [width, height] of sizes) {
      for (const region of ['world', 'europe'] as const) {
        const adapter = createMapProjection('naturalEarth1', width, height, undefined, region);
        const px = adapter.toPx(paris);
        expect(px, `${region} ${width}x${height}`).not.toBeNull();
        expect(px!.x).toBeGreaterThanOrEqual(0);
        expect(px!.x).toBeLessThanOrEqual(width);
        expect(px!.y).toBeGreaterThanOrEqual(0);
        expect(px!.y).toBeLessThanOrEqual(height);
        const back = adapter.toGeo(px!);
        expect(Math.abs(back!.lat - paris.lat)).toBeLessThan(0.05);
        expect(Math.abs(back!.lon - paris.lon)).toBeLessThan(0.05);
      }
    }
  });

  for (const region of ['europe', 'uefa'] as const) {
    it(`${region}: все точки региона видны на экране и roundtrip toGeo(toPx(p)) ≈ p`, () => {
      const adapter = createMapProjection('naturalEarth1', 800, 400, 8, region);
      for (const { name, geo } of REGION_POINTS[region]) {
        const px = adapter.toPx(geo);
        expect(px, `${region}: toPx вернул null для ${name}`).not.toBeNull();
        expect(px!.x, name).toBeGreaterThanOrEqual(0);
        expect(px!.x, name).toBeLessThanOrEqual(800);
        expect(px!.y, name).toBeGreaterThanOrEqual(0);
        expect(px!.y, name).toBeLessThanOrEqual(400);

        const back = adapter.toGeo(px!);
        expect(back, `${region}: toGeo вернул null для ${name}`).not.toBeNull();
        expect(Math.abs(back!.lat - geo.lat)).toBeLessThan(0.01);
        expect(Math.abs(back!.lon - geo.lon)).toBeLessThan(0.01);
      }

      // Сетка пикселей внутри экрана: toPx(toGeo(px)) ≈ px
      for (let x = 20; x <= 780; x += 95) {
        for (let y = 20; y <= 380; y += 60) {
          const geo = adapter.toGeo({ x, y });
          expect(geo, `${region}: toGeo(${x},${y})`).not.toBeNull();
          const px = adapter.toPx(geo!);
          expect(Math.abs(px!.x - x)).toBeLessThan(0.01);
          expect(Math.abs(px!.y - y)).toBeLessThan(0.01);
        }
      }
    });

    it(`${region}: рамка региона заполняет экран, а пользовательская проекция не влияет на карту`, () => {
      const a = createMapProjection('naturalEarth1', 800, 400, 8, region);
      const b = createMapProjection('robinson', 800, 400, 8, region);
      const paris = { lat: 48.8566, lon: 2.3522 };
      expect(a.toPx(paris)).toEqual(b.toPx(paris));

      // Рамка вписана по высоте: верх и низ рамки почти касаются краёв экрана
      const frame = buildRegionFrame(region);
      const ys = frame.coordinates.map(([lon, lat]) => a.toPx({ lat, lon })!.y);
      const xs = frame.coordinates.map(([lon, lat]) => a.toPx({ lat, lon })!.x);
      expect(Math.min(...ys)).toBeLessThan(20);
      expect(Math.max(...ys)).toBeGreaterThan(380);
      expect(Math.min(...xs)).toBeGreaterThanOrEqual(7);
      expect(Math.max(...xs)).toBeLessThanOrEqual(793);
      // Ширина рамки — не меньше половины экрана (регион не «теряется» в углу)
      expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(400);

      // Тап за пределами экрана региональной карты не превращается в координаты
      expect(a.toGeo({ x: -10, y: 200 })).toBeNull();
      expect(a.toGeo({ x: 400, y: 410 })).toBeNull();
    });

    it(`${region}: Париж лежит в ожидаемой области экрана (запад-центр), Москва — восточнее и выше`, () => {
      const adapter = createMapProjection('naturalEarth1', 800, 400, 8, region);
      const paris = adapter.toPx({ lat: 48.8566, lon: 2.3522 })!;
      const moscow = adapter.toPx({ lat: 55.7558, lon: 37.6173 })!;
      expect(paris.x).toBeGreaterThan(150);
      expect(paris.x).toBeLessThan(400);
      expect(paris.y).toBeGreaterThan(150);
      expect(paris.y).toBeLessThan(300);
      expect(moscow.x).toBeGreaterThan(paris.x + 100);
      expect(moscow.y).toBeLessThan(paris.y);
    });

    it(`${region}: SVG содержит только sphere/graticule/land/markers, океан закрывает весь экран`, () => {
      const container = document.createElement('div');
      const instance = MapRenderer.render(
        container,
        { projection: 'robinson', palette: 'midnight' },
        { region, perfectRadiusKm: 25 },
      );
      const svg = container.querySelector('svg[data-testid="world-map-svg"]')!;
      expect(svg.getAttribute('data-region')).toBe(region);
      const layers = Array.from(svg.querySelectorAll('[data-layer]')).map((el) =>
        el.getAttribute('data-layer'),
      );
      expect(layers).toEqual(['sphere', 'graticule', 'land', 'lakes', 'markers']);
      expect(svg.querySelector('[data-layer="sphere"]')!.getAttribute('d')).toBe(
        'M0,0L800,0L800,400L0,400Z',
      );
      expect(svg.querySelector('[data-layer="graticule"]')!.getAttribute('d')!.length).toBeGreaterThan(
        100,
      );
      expect(svg.querySelector('[data-layer="land"]')!.getAttribute('d')!.length).toBeGreaterThan(1000);
      expect(svg.querySelector('[data-layer="lakes"]')!.getAttribute('d')!.length).toBeGreaterThan(10);

      // Кольцо идеального попадания учитывает радиус из параметров раунда
      instance.setMarkers({ target: { lat: 48.8566, lon: 2.3522 } });
      const smallRing = svg.querySelector('[data-marker="perfect-ring"]')!.getAttribute('d')!;
      instance.destroy();

      const container2 = document.createElement('div');
      const instance2 = MapRenderer.render(
        container2,
        { projection: 'robinson', palette: 'midnight' },
        { region, markers: { target: { lat: 48.8566, lon: 2.3522 } } },
      );
      const bigRing = container2.querySelector('[data-marker="perfect-ring"]')!.getAttribute('d')!;
      const widthOf = (d: string) => {
        const xs = Array.from(d.matchAll(/[ML]([\d.-]+),/g)).map((m) => Number(m[1]));
        return Math.max(...xs) - Math.min(...xs);
      };
      expect(widthOf(bigRing)).toBeGreaterThan(widthOf(smallRing) * 4);
      instance2.destroy();
    });
  }
});

describe('Региональные карты (D54): uk, usa, russia', () => {
  const REGION_POINTS: Record<'uk' | 'usa' | 'russia', Array<{ name: string; geo: GeoPoint }>> = {
    uk: [
      { name: 'Лондон', geo: { lat: 51.5074, lon: -0.1278 } },
      { name: 'Эдинбург', geo: { lat: 55.9533, lon: -3.1883 } },
      { name: 'Белфаст', geo: { lat: 54.5973, lon: -5.9301 } },
      { name: 'Дублин', geo: { lat: 53.3498, lon: -6.2603 } },
    ],
    usa: [
      { name: 'Вашингтон', geo: { lat: 38.9072, lon: -77.0369 } },
      { name: 'Лос-Анджелес', geo: { lat: 34.0522, lon: -118.2437 } },
      { name: 'Майами', geo: { lat: 25.7617, lon: -80.1918 } },
      { name: 'Сиэтл', geo: { lat: 47.6062, lon: -122.3321 } },
    ],
    russia: [
      { name: 'Москва', geo: { lat: 55.7558, lon: 37.6173 } },
      { name: 'Калининград', geo: { lat: 54.7104, lon: 20.4522 } },
      { name: 'Владивосток', geo: { lat: 43.1155, lon: 131.8855 } },
      { name: 'Провидения', geo: { lat: 64.4229, lon: -173.226 } },
    ],
  };

  for (const region of ['uk', 'usa', 'russia'] as const) {
    it(`${region}: все точки региона видны на экране и roundtrip toGeo(toPx(p)) ≈ p`, () => {
      const adapter = createMapProjection('naturalEarth1', 800, 400, 8, region);
      for (const { name, geo } of REGION_POINTS[region]) {
        const px = adapter.toPx(geo);
        expect(px, `${region}: toPx вернул null для ${name}`).not.toBeNull();
        expect(px!.x, name).toBeGreaterThanOrEqual(0);
        expect(px!.x, name).toBeLessThanOrEqual(800);
        expect(px!.y, name).toBeGreaterThanOrEqual(0);
        expect(px!.y, name).toBeLessThanOrEqual(400);

        const back = adapter.toGeo(px!);
        expect(back, `${region}: toGeo вернул null для ${name}`).not.toBeNull();
        expect(Math.abs(back!.lat - geo.lat)).toBeLessThan(0.05);
        const dLon = Math.abs(back!.lon - geo.lon);
        expect(Math.min(dLon, 360 - dLon)).toBeLessThan(0.05);
      }
    });

    it(`${region}: рамка региона заполняет экран`, () => {
      const adapter = createMapProjection('naturalEarth1', 800, 400, 8, region);
      const frame = buildRegionFrame(region);
      const ys = frame.coordinates.map(([lon, lat]) => adapter.toPx({ lat, lon })!.y);
      const xs = frame.coordinates.map(([lon, lat]) => adapter.toPx({ lat, lon })!.x);
      expect(Math.min(...ys)).toBeLessThan(20);
      expect(Math.max(...ys)).toBeGreaterThan(380);
      // UK уже по долготе, на landscape рамка уже 400 px — это нормально
      const minWidth = region === 'uk' ? 240 : 400;
      expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(minWidth);
    });
  }
});

describe('Инвариант «без государственных границ»', () => {
  it('в исходном коде apps/web/src и packages/ нет импортов или обращений к countries / borders слоям', () => {
    const webSrcFiles = collectSourceFiles(path.join(REPO_ROOT, 'apps/web/src'));
    const packagesSharedFiles = collectSourceFiles(path.join(REPO_ROOT, 'packages/shared/src'));
    const packagesContentFiles = collectSourceFiles(path.join(REPO_ROOT, 'packages/content/src'));
    const packagesScriptsFiles = collectSourceFiles(
      path.join(REPO_ROOT, 'packages/content/scripts'),
    );

    const allFiles = [
      ...webSrcFiles,
      ...packagesSharedFiles,
      ...packagesContentFiles,
      ...packagesScriptsFiles,
    ];
    expect(allFiles.length).toBeGreaterThan(0);

    const forbiddenPatterns = [
      /countries-110m/i,
      /countries-50m/i,
      /countries-10m/i,
      /objects\.countries/i,
      /objects\.borders/i,
      /admin_0_boundary/i,
    ];

    for (const file of allFiles) {
      const content = fs.readFileSync(file, 'utf8');
      const rel = path.relative(REPO_ROOT, file);
      for (const pattern of forbiddenPatterns) {
        expect(content, `Запрещённый паттерн ${pattern} найден в ${rel}`).not.toMatch(pattern);
      }
    }
  });

  it('рендерит в SVG только слои sphere, graticule, land, markers без единого элемента границ государств', () => {
    const container = document.createElement('div');
    const instance = MapRenderer.render(container, {
      projection: 'naturalEarth1',
      palette: 'midnight',
    });

    const svg = container.querySelector('svg[data-testid="world-map-svg"]');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('viewBox')).toBe('0 0 800 400');

    const layers = Array.from(svg!.querySelectorAll('[data-layer]')).map((el) =>
      el.getAttribute('data-layer'),
    );
    expect(layers).toEqual(['sphere', 'graticule', 'land', 'lakes', 'markers']);

    // Проверяем, что пути сферы, сетки и суши реально сгенерированы (не пустые)
    const sphereD = svg!.querySelector('[data-layer="sphere"]')?.getAttribute('d') ?? '';
    const graticuleD = svg!.querySelector('[data-layer="graticule"]')?.getAttribute('d') ?? '';
    const landD = svg!.querySelector('[data-layer="land"]')?.getAttribute('d') ?? '';
    expect(sphereD.length).toBeGreaterThan(10);
    expect(graticuleD.length).toBeGreaterThan(100);
    expect(landD.length).toBeGreaterThan(1000);

    // Ни одного элемента в SVG не должно иметь классов/атрибутов country, countries, border, admin
    const allElements = Array.from(svg!.querySelectorAll('*'));
    for (const el of allElements) {
      for (const attr of Array.from(el.attributes)) {
        if (attr.name === 'aria-label') continue;
        expect(attr.value.toLowerCase()).not.toMatch(/country|countries|border|admin/);
      }
    }

    instance.destroy();
  });
});

describe('MapRenderer: маркеры, смена стиля, клики и destroy', () => {
  it('корректно отображает и очищает маркеры tap, target, distance-line и perfect-ring через setMarkers', () => {
    const container = document.createElement('div');
    const instance = MapRenderer.render(container, {
      projection: 'naturalEarth1',
      palette: 'midnight',
    });

    const svg = container.querySelector('svg[data-testid="world-map-svg"]')!;
    expect(svg.querySelector('[data-marker="tap"]')).toBeNull();
    expect(svg.querySelector('[data-marker="target"]')).toBeNull();

    // Устанавливаем и тап, и цель
    instance.setMarkers({
      tap: { lat: 48.8566, lon: 2.3522 }, // Париж
      target: { lat: 52.52, lon: 13.405 }, // Берлин
      showLine: true,
    });

    expect(svg.querySelector('[data-marker="tap"]')).not.toBeNull();
    expect(svg.querySelector('[data-marker="target"]')).not.toBeNull();
    expect(svg.querySelector('[data-marker="distance-line"]')).not.toBeNull();
    expect(svg.querySelector('[data-marker="perfect-ring"]')).not.toBeNull();

    // Очищаем маркеры
    instance.setMarkers({});
    expect(svg.querySelector('[data-marker="tap"]')).toBeNull();
    expect(svg.querySelector('[data-marker="target"]')).toBeNull();
    expect(svg.querySelector('[data-marker="distance-line"]')).toBeNull();

    instance.destroy();
  });

  it('обновляет цвета палитры и пересчитывает проекцию при вызове updateStyle', () => {
    const container = document.createElement('div');
    const instance = MapRenderer.render(container, {
      projection: 'naturalEarth1',
      palette: 'midnight',
    });

    const svg = container.querySelector('svg[data-testid="world-map-svg"]')!;
    const landEl = svg.querySelector('[data-layer="land"]')!;
    const initialPathD = landEl.getAttribute('d');
    expect(landEl.getAttribute('fill')).toBe(MAP_PALETTES.midnight.landFill);

    instance.updateStyle({
      projection: 'robinson',
      palette: 'paper',
    });

    expect(landEl.getAttribute('fill')).toBe(getMapPalette('paper').landFill);
    expect(landEl.getAttribute('d')).not.toBe(initialPathD);

    instance.destroy();
    expect(container.querySelector('svg')).toBeNull();
  });

  it('переводит координаты клика через getBoundingClientRect в GeoPoint и вызывает onTap', () => {
    const container = document.createElement('div');
    const onTap = vi.fn();
    const instance = MapRenderer.render(
      container,
      { projection: 'equirectangular', palette: 'emerald' },
      { onTap },
    );

    const svg = container.querySelector('svg[data-testid="world-map-svg"]')!;
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 800,
      height: 400,
      right: 800,
      bottom: 400,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    // Клик по центру карты (400, 200) → (lat ≈ 0, lon ≈ 0)
    svg.dispatchEvent(new MouseEvent('click', { clientX: 400, clientY: 200, bubbles: true }));

    expect(onTap).toHaveBeenCalledTimes(1);
    const [tappedGeo, tappedPx] = onTap.mock.calls[0]!;
    expect(tappedPx).toEqual({ x: 400, y: 200 });
    expect(Math.abs(tappedGeo.lat)).toBeLessThan(0.1);
    expect(Math.abs(tappedGeo.lon)).toBeLessThan(0.1);

    instance.destroy();
  });
});
