// Регионы карты (D26): рамка в градусах, в которую вписывается проекция.
// Карта рисует только сушу; рамка лишь задаёт, какая часть мира видна.

import type { GeoPoint, MapRegionId } from './types.js';

export interface MapRegion {
  id: MapRegionId;
  // Границы рамки в градусах: запад/восток — долгота, юг/север — широта
  bounds: { west: number; south: number; east: number; north: number };
}

export const MAP_REGIONS: Record<MapRegionId, MapRegion> = {
  world: { id: 'world', bounds: { west: -180, south: -90, east: 180, north: 90 } },
  // Исландия, Пиренеи, Кипр, Кавказ, Урал
  europe: { id: 'europe', bounds: { west: -25, south: 34, east: 45, north: 71 } },
  // Европа + Баку и Алматы (клубы из стран УЕФА за пределами Европы)
  uefa: { id: 'uefa', bounds: { west: -25, south: 30, east: 80, north: 71 } },
};

export function getMapRegion(id: MapRegionId | undefined): MapRegion {
  return MAP_REGIONS[id ?? 'world'];
}

export function isPointInRegion(point: GeoPoint, id: MapRegionId | undefined): boolean {
  const { west, south, east, north } = getMapRegion(id).bounds;
  return point.lon >= west && point.lon <= east && point.lat >= south && point.lat <= north;
}
