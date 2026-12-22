// Обрезка полигонов суши и озёр по рамке региона (D53).
// Рамка с west > east пересекает 180-й меридиан: долготы разворачиваются в непрерывный интервал.

import {
  type MapRegionBounds,
  lonInRegion,
  regionCrossesAntimeridian,
} from '@geo/shared';
import { geoArea } from 'd3-geo';

export type LonLat = [number, number];

export interface GeoJsonGeometry {
  type: string;
  coordinates?: unknown;
  geometries?: GeoJsonGeometry[];
}

export interface GeoJsonFeature {
  type: 'Feature';
  properties?: Record<string, unknown> | null;
  geometry: GeoJsonGeometry | null;
}

export interface GeoJsonFeatureCollection {
  type: 'FeatureCollection';
  features: GeoJsonFeature[];
}

function closeRing(ring: LonLat[]): LonLat[] {
  if (ring.length === 0) return ring;
  const first = ring[0]!;
  const last = ring[ring.length - 1]!;
  if (first[0] === last[0] && first[1] === last[1]) return ring;
  return [...ring, [first[0], first[1]]];
}

function unwrapLon(lon: number, west: number): number {
  let x = lon;
  while (x < west) x += 360;
  while (x >= west + 360) x -= 360;
  return x;
}

function wrapLon(lon: number): number {
  let x = lon;
  while (x > 180) x -= 360;
  while (x < -180) x += 360;
  return x;
}

function clipEdge(
  ring: LonLat[],
  inside: (p: LonLat) => boolean,
  intersect: (a: LonLat, b: LonLat) => LonLat,
): LonLat[] {
  if (ring.length === 0) return [];
  const out: LonLat[] = [];
  for (let i = 0; i < ring.length; i++) {
    const current = ring[i]!;
    const prev = ring[(i + ring.length - 1) % ring.length]!;
    const currentIn = inside(current);
    const prevIn = inside(prev);
    if (currentIn) {
      if (!prevIn) out.push(intersect(prev, current));
      out.push(current);
    } else if (prevIn) {
      out.push(intersect(prev, current));
    }
  }
  return out;
}

function intersectVertical(a: LonLat, b: LonLat, x: number): LonLat {
  const dx = b[0] - a[0];
  const t = dx === 0 ? 0 : (x - a[0]) / dx;
  return [x, a[1] + (b[1] - a[1]) * t];
}

function intersectHorizontal(a: LonLat, b: LonLat, y: number): LonLat {
  const dy = b[1] - a[1];
  const t = dy === 0 ? 0 : (y - a[1]) / dy;
  return [a[0] + (b[0] - a[0]) * t, y];
}

// Клип кольца прямоугольником в плоскости lon/lat (после разворота антимеридиана)
export function clipRingToBounds(ring: LonLat[], bounds: MapRegionBounds): LonLat[] | null {
  const wrap = regionCrossesAntimeridian(bounds);
  const west = bounds.west;
  const east = wrap ? bounds.east + 360 : bounds.east;
  const south = bounds.south;
  const north = bounds.north;

  let work: LonLat[] = ring.map(([lon, lat]) => [wrap ? unwrapLon(lon, west) : lon, lat]);
  if (work.length >= 2) {
    const first = work[0]!;
    const last = work[work.length - 1]!;
    if (first[0] === last[0] && first[1] === last[1]) work = work.slice(0, -1);
  }

  work = clipEdge(work, (p) => p[0] >= west, (a, b) => intersectVertical(a, b, west));
  work = clipEdge(work, (p) => p[0] <= east, (a, b) => intersectVertical(a, b, east));
  work = clipEdge(work, (p) => p[1] >= south, (a, b) => intersectHorizontal(a, b, south));
  work = clipEdge(work, (p) => p[1] <= north, (a, b) => intersectHorizontal(a, b, north));

  if (work.length < 3) return null;
  const wrapped = work.map(([lon, lat]) => [wrapLon(lon), lat] as LonLat);
  return closeRing(wrapped);
}

function clipPolygonCoords(polygon: LonLat[][], bounds: MapRegionBounds): LonLat[][] | null {
  const rings: LonLat[][] = [];
  for (let i = 0; i < polygon.length; i++) {
    const clipped = clipRingToBounds(polygon[i]!, bounds);
    if (!clipped) {
      if (i === 0) return null;
      continue;
    }
    rings.push(clipped);
  }
  return rings.length > 0 ? rings : null;
}

const TWO_PI = 2 * Math.PI;

// После клипа в lon/lat d3-geo может принять кольцо за «большую» часть сферы.
// Разворачиваем кольца так, чтобы суша снова была меньшей площадью.
function rewindPolygon(polygon: LonLat[][]): LonLat[][] {
  return polygon.map((ring, index) => {
    const area = geoArea({ type: 'Polygon', coordinates: [ring] });
    const tooBig = area > TWO_PI;
    if (index === 0) return tooBig ? [...ring].reverse() : ring;
    return tooBig ? ring : [...ring].reverse();
  });
}

export function rewindGeometry(geometry: GeoJsonGeometry): GeoJsonGeometry {
  if (geometry.type === 'Polygon') {
    return { type: 'Polygon', coordinates: rewindPolygon(geometry.coordinates as LonLat[][]) };
  }
  if (geometry.type === 'MultiPolygon') {
    return {
      type: 'MultiPolygon',
      coordinates: (geometry.coordinates as LonLat[][][]).map(rewindPolygon),
    };
  }
  if (geometry.type === 'GeometryCollection' && geometry.geometries) {
    return { type: 'GeometryCollection', geometries: geometry.geometries.map(rewindGeometry) };
  }
  return geometry;
}

function polygonsFromGeometry(geometry: GeoJsonGeometry | null): LonLat[][][] {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return [geometry.coordinates as LonLat[][]];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates as LonLat[][][];
  if (geometry.type === 'GeometryCollection' && geometry.geometries) {
    return geometry.geometries.flatMap(polygonsFromGeometry);
  }
  return [];
}

function geometryFromPolygons(polygons: LonLat[][][]): GeoJsonGeometry | null {
  if (polygons.length === 0) return null;
  if (polygons.length === 1) return rewindGeometry({ type: 'Polygon', coordinates: polygons[0]! });
  return rewindGeometry({ type: 'MultiPolygon', coordinates: polygons });
}

export function clipGeometry(geometry: GeoJsonGeometry, bounds: MapRegionBounds): GeoJsonGeometry | null {
  // Рамку через 180° режем двумя обычными прямоугольниками: иначе кольцо
  // пересекает антимеридиан и d3-geo рисует ломаный контур через весь экран.
  if (regionCrossesAntimeridian(bounds)) {
    const westPart = clipGeometry(geometry, {
      west: bounds.west,
      south: bounds.south,
      east: 180,
      north: bounds.north,
    });
    const eastPart = clipGeometry(geometry, {
      west: -180,
      south: bounds.south,
      east: bounds.east,
      north: bounds.north,
    });
    return geometryFromPolygons([...polygonsFromGeometry(westPart), ...polygonsFromGeometry(eastPart)]);
  }

  if (geometry.type === 'Polygon') {
    const clipped = clipPolygonCoords(geometry.coordinates as LonLat[][], bounds);
    return clipped ? rewindGeometry({ type: 'Polygon', coordinates: clipped }) : null;
  }
  if (geometry.type === 'MultiPolygon') {
    const polygons: LonLat[][][] = [];
    for (const polygon of geometry.coordinates as LonLat[][][]) {
      const clipped = clipPolygonCoords(polygon, bounds);
      if (clipped) polygons.push(clipped);
    }
    return geometryFromPolygons(polygons);
  }
  if (geometry.type === 'GeometryCollection' && geometry.geometries) {
    const geometries = geometry.geometries
      .map((g) => clipGeometry(g, bounds))
      .filter((g): g is GeoJsonGeometry => g !== null);
    if (geometries.length === 0) return null;
    return { type: 'GeometryCollection', geometries };
  }
  return geometry;
}

export function clipFeatureCollection(
  collection: GeoJsonFeatureCollection,
  bounds: MapRegionBounds,
): GeoJsonFeatureCollection {
  const features: GeoJsonFeature[] = [];
  for (const feature of collection.features) {
    if (!feature.geometry) continue;
    const geometry = clipGeometry(feature.geometry, bounds);
    if (!geometry) continue;
    features.push({ type: 'Feature', properties: feature.properties ?? {}, geometry });
  }
  return { type: 'FeatureCollection', features };
}

export function geometryIntersectsBounds(geometry: GeoJsonGeometry, bounds: MapRegionBounds): boolean {
  let hit = false;
  const visit = (coords: unknown): void => {
    if (hit || !Array.isArray(coords)) return;
    if (typeof coords[0] === 'number') {
      const lon = coords[0] as number;
      const lat = coords[1] as number;
      if (lonInRegion(lon, bounds) && lat >= bounds.south && lat <= bounds.north) hit = true;
      return;
    }
    for (const child of coords) visit(child);
  };
  if (geometry.coordinates) visit(geometry.coordinates);
  if (geometry.geometries) {
    for (const g of geometry.geometries) {
      if (geometryIntersectsBounds(g, bounds)) return true;
    }
  }
  return hit;
}
