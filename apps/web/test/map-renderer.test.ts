// @vitest-environment jsdom
// Unit-тесты рендерера карты мира, проекций и жёсткого инварианта «без государственных границ».

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { GeoPoint, ProjectionName } from '@geo/shared';
import { describe, expect, it, vi } from 'vitest';
import { MapRenderer } from '../src/map/MapRenderer.js';
import { MAP_PALETTES, getMapPalette } from '../src/map/palettes.js';
import { createMapProjection } from '../src/map/projections.js';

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
    expect(layers).toEqual(['sphere', 'graticule', 'land', 'markers']);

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
