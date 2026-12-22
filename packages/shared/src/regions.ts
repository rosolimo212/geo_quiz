// Регионы карты (D26, D54): рамка в градусах, в которую вписывается проекция.
// Карта рисует только сушу и озёра; рамка лишь задаёт, какая часть мира видна.
// Если west > east, рамка пересекает 180-й меридиан (Россия).

import type { GeoPoint, MapRegionId } from './types.js';

export interface MapRegionBounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

export interface MapRegion {
  id: MapRegionId;
  bounds: MapRegionBounds;
  // Запас вокруг рамки при обрезке геометрии, градусы (D53)
  clipMarginDeg: number;
}

export const MAP_REGIONS: Record<MapRegionId, MapRegion> = {
  world: {
    id: 'world',
    bounds: { west: -180, south: -90, east: 180, north: 90 },
    clipMarginDeg: 0,
  },
  // Исландия, Пиренеи, Кипр, Кавказ, Урал
  europe: {
    id: 'europe',
    bounds: { west: -25, south: 34, east: 45, north: 71 },
    clipMarginDeg: 8,
  },
  // Европа + Баку и Алматы (клубы из стран УЕФА за пределами Европы)
  uefa: {
    id: 'uefa',
    bounds: { west: -25, south: 30, east: 80, north: 71 },
    clipMarginDeg: 8,
  },
  // Британские острова вместе с Ирландией — иначе запад карты пустой
  uk: {
    id: 'uk',
    bounds: { west: -11.5, south: 49.5, east: 2.0, north: 61.2 },
    clipMarginDeg: 3,
  },
  // 48 штатов; Аляска и Гавайи на этой рамке слишком уменьшили бы основную карту
  usa: {
    id: 'usa',
    bounds: { west: -125.5, south: 24.3, east: -66.5, north: 49.5 },
    clipMarginDeg: 5,
  },
  // Калининград → Чукотка через антимеридиан
  russia: {
    id: 'russia',
    bounds: { west: 19, south: 41, east: -169, north: 82 },
    clipMarginDeg: 6,
  },
};

export const MAP_REGION_IDS = Object.keys(MAP_REGIONS) as MapRegionId[];

export function getMapRegion(id: MapRegionId | undefined): MapRegion {
  return MAP_REGIONS[id ?? 'world'];
}

export function regionCrossesAntimeridian(bounds: MapRegionBounds): boolean {
  return bounds.west > bounds.east;
}

export function lonInRegion(lon: number, bounds: MapRegionBounds): boolean {
  if (!regionCrossesAntimeridian(bounds)) {
    return lon >= bounds.west && lon <= bounds.east;
  }
  return lon >= bounds.west || lon <= bounds.east;
}

export function isPointInRegion(point: GeoPoint, id: MapRegionId | undefined): boolean {
  const { bounds } = getMapRegion(id);
  return lonInRegion(point.lon, bounds) && point.lat >= bounds.south && point.lat <= bounds.north;
}

// Долготный пролёт рамки в градусах (для России — через 180°)
export function regionLonSpan(bounds: MapRegionBounds): number {
  if (!regionCrossesAntimeridian(bounds)) return bounds.east - bounds.west;
  return 180 - bounds.west + (bounds.east + 180);
}

export function regionCenterLon(bounds: MapRegionBounds): number {
  let lon = bounds.west + regionLonSpan(bounds) / 2;
  if (lon > 180) lon -= 360;
  if (lon < -180) lon += 360;
  return lon;
}

export function lonAtRegionFraction(bounds: MapRegionBounds, t: number): number {
  let lon = bounds.west + regionLonSpan(bounds) * t;
  if (lon > 180) lon -= 360;
  if (lon < -180) lon += 360;
  return lon;
}

export function expandRegionBounds(bounds: MapRegionBounds, marginDeg: number): MapRegionBounds {
  const south = Math.max(-90, bounds.south - marginDeg);
  const north = Math.min(90, bounds.north + marginDeg);
  if (!regionCrossesAntimeridian(bounds)) {
    return {
      west: Math.max(-180, bounds.west - marginDeg),
      south,
      east: Math.min(180, bounds.east + marginDeg),
      north,
    };
  }
  let west = bounds.west - marginDeg;
  let east = bounds.east + marginDeg;
  if (west < -180) west += 360;
  if (east > 180) east -= 360;
  return { west, south, east, north };
}
