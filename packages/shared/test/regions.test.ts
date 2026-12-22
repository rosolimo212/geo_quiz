// Рамки регионов: обычные и с переходом через 180-й меридиан (D54).

import { describe, expect, it } from 'vitest';
import {
  expandRegionBounds,
  isPointInRegion,
  lonAtRegionFraction,
  regionCenterLon,
  regionLonSpan,
} from '../src/regions.js';

describe('Регионы карты', () => {
  it('Европа, Великобритания и США не пускают далёкие точки', () => {
    expect(isPointInRegion({ lat: 48.85, lon: 2.35 }, 'europe')).toBe(true);
    expect(isPointInRegion({ lat: 35.68, lon: 139.65 }, 'europe')).toBe(false);
    expect(isPointInRegion({ lat: 51.5, lon: -0.12 }, 'uk')).toBe(true);
    expect(isPointInRegion({ lat: 53.35, lon: -6.26 }, 'uk')).toBe(true);
    expect(isPointInRegion({ lat: 40.7, lon: -74.0 }, 'usa')).toBe(true);
    expect(isPointInRegion({ lat: 21.3, lon: -157.8 }, 'usa')).toBe(false);
  });

  it('Россия включает Калининград, Москву, Владивосток и Чукотку за 180°', () => {
    expect(isPointInRegion({ lat: 54.71, lon: 20.51 }, 'russia')).toBe(true);
    expect(isPointInRegion({ lat: 55.76, lon: 37.62 }, 'russia')).toBe(true);
    expect(isPointInRegion({ lat: 43.12, lon: 131.89 }, 'russia')).toBe(true);
    expect(isPointInRegion({ lat: 64.42, lon: -173.23 }, 'russia')).toBe(true);
    expect(isPointInRegion({ lat: 61.22, lon: -149.9 }, 'russia')).toBe(false);
    expect(isPointInRegion({ lat: 48.85, lon: 2.35 }, 'russia')).toBe(false);
  });

  it('центр и пролёт рамки России считаются через антимеридиан', () => {
    const bounds = { west: 19, south: 41, east: -169, north: 82 };
    expect(regionLonSpan(bounds)).toBeCloseTo(172, 5);
    expect(regionCenterLon(bounds)).toBeCloseTo(105, 5);
    expect(lonAtRegionFraction(bounds, 0)).toBeCloseTo(19, 5);
    expect(lonAtRegionFraction(bounds, 1)).toBeCloseTo(-169, 5);
    const mid = lonAtRegionFraction(bounds, 0.95);
    expect(mid < 0 || mid > 170).toBe(true);
  });

  it('запас обрезки расширяет обычную рамку и рамку через 180°', () => {
    expect(expandRegionBounds({ west: -25, south: 34, east: 45, north: 71 }, 8)).toEqual({
      west: -33,
      south: 26,
      east: 53,
      north: 79,
    });
    const russia = expandRegionBounds({ west: 19, south: 41, east: -169, north: 82 }, 6);
    expect(russia.west).toBe(13);
    expect(russia.east).toBe(-163);
    expect(russia.south).toBe(35);
    expect(russia.north).toBe(88);
  });
});
