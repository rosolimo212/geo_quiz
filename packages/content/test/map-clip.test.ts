// Обрезка суши по рамке региона: прямоугольник и переход через 180°.

import { geoArea, geoContains } from 'd3-geo';
import { describe, expect, it } from 'vitest';
import { clipGeometry, clipRingToBounds } from '../scripts/map-clip.js';

describe('Обрезка геометрии карты', () => {
  it('прямоугольник обрезает квадрат, выходящий за рамку', () => {
    const ring: Array<[number, number]> = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
      [0, 0],
    ];
    const clipped = clipRingToBounds(ring, { west: 2, south: 2, east: 8, north: 8 });
    expect(clipped).not.toBeNull();
    for (const [lon, lat] of clipped!) {
      expect(lon).toBeGreaterThanOrEqual(2 - 1e-9);
      expect(lon).toBeLessThanOrEqual(8 + 1e-9);
      expect(lat).toBeGreaterThanOrEqual(2 - 1e-9);
      expect(lat).toBeLessThanOrEqual(8 + 1e-9);
    }
  });

  it('полигон целиком вне рамки отбрасывается', () => {
    const geom = clipGeometry(
      {
        type: 'Polygon',
        coordinates: [
          [
            [20, 20],
            [21, 20],
            [21, 21],
            [20, 21],
            [20, 20],
          ],
        ],
      },
      { west: 0, south: 0, east: 10, north: 10 },
    );
    expect(geom).toBeNull();
  });

  it('рамка через 180° сохраняет точки и на 170°, и на −175°', () => {
    const ring: Array<[number, number]> = [
      [170, 65],
      [175, 65],
      [-175, 65],
      [-170, 65],
      [-170, 70],
      [170, 70],
      [170, 65],
    ];
    const clipped = clipRingToBounds(ring, { west: 160, south: 60, east: -160, north: 75 });
    expect(clipped).not.toBeNull();
    const lons = clipped!.map(([lon]) => lon);
    expect(lons.some((lon) => lon > 160)).toBe(true);
    expect(lons.some((lon) => lon < -160)).toBe(true);
  });

  it('после обрезки большого полигона суша остаётся меньшей частью сферы', () => {
    const geom = clipGeometry(
      {
        type: 'Polygon',
        coordinates: [
          [
            [-20, 30],
            [40, 30],
            [40, 70],
            [-20, 70],
            [-20, 30],
          ],
        ],
      },
      { west: -10, south: 40, east: 20, north: 60 },
    );
    expect(geom).not.toBeNull();
    expect(geoArea(geom as Parameters<typeof geoArea>[0])).toBeLessThan(2 * Math.PI);
    expect(geoContains(geom as Parameters<typeof geoContains>[0], [0, 50])).toBe(true);
    expect(geoContains(geom as Parameters<typeof geoContains>[0], [100, 0])).toBe(false);
  });
});
