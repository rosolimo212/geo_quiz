// Сборка геометрии карт без сети (D52, D53):
// мир — land 50m из world-atlas + озёра 50m; регионы — обрезанные land+lakes 10m.

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  MAP_REGION_IDS,
  type MapRegionId,
  expandRegionBounds,
  getMapRegion,
} from '@geo/shared';
import { feature } from 'topojson-client';
import { topology } from 'topojson-server';
import type { Topology } from 'topojson-specification';
import { DATA_DIR } from './packs-lib.js';
import {
  clipFeatureCollection,
  clipGeometry,
  type GeoJsonFeatureCollection,
  type GeoJsonGeometry,
} from './map-clip.js';
import { NATURAL_EARTH_DIR } from './fetch-natural-earth.js';

export const MAPS_DIR = path.join(DATA_DIR, 'maps');

const LAND_QUANTIZATION = 1e5;

interface LandTopologyFile {
  type: string;
  objects?: Record<string, unknown>;
  arcs: unknown;
  bbox?: unknown;
  transform?: unknown;
}

function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
}

function landOnlyTopology(raw: LandTopologyFile, source: string): Record<string, unknown> {
  if (!raw.objects || !raw.objects.land) {
    throw new Error(`${source} does not contain objects.land`);
  }
  return {
    type: raw.type,
    objects: { land: raw.objects.land },
    arcs: raw.arcs,
    ...(raw.bbox ? { bbox: raw.bbox } : {}),
    ...(raw.transform ? { transform: raw.transform } : {}),
  };
}

function loadWorldAtlasLand(scale: '50m' | '10m'): LandTopologyFile {
  const require = createRequire(import.meta.url);
  const file = require.resolve(`world-atlas/land-${scale}.json`);
  return readJson<LandTopologyFile>(file);
}

function landFeatureCollection(scale: '50m' | '10m'): GeoJsonFeatureCollection {
  const topo = landOnlyTopology(loadWorldAtlasLand(scale), `world-atlas/land-${scale}.json`);
  const converted = feature(
    topo as unknown as Topology,
    (topo as unknown as Topology).objects.land!,
  ) as unknown as GeoJsonFeatureCollection | { type: string; geometry: GeoJsonGeometry };
  if (converted.type === 'FeatureCollection') return converted as GeoJsonFeatureCollection;
  return {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: (converted as { geometry: GeoJsonGeometry }).geometry }],
  };
}

function loadLakes(scale: '50m' | '10m'): GeoJsonFeatureCollection {
  const file = path.join(NATURAL_EARTH_DIR, `ne_${scale}_lakes.geojson`);
  if (!fs.existsSync(file)) {
    throw new Error(`нет кэша ${file} — выполните npm run fetch:maps`);
  }
  const raw = readJson<GeoJsonFeatureCollection>(file);
  if (raw.type !== 'FeatureCollection' || !Array.isArray(raw.features)) {
    throw new Error(`${file}: ожидался GeoJSON FeatureCollection`);
  }
  return raw;
}

function lakesToTopology(lakes: GeoJsonFeatureCollection): Record<string, unknown> {
  const topo = topology(
    {
      lakes: {
        type: 'FeatureCollection',
        features: lakes.features.map((f) => ({
          type: 'Feature',
          properties: {},
          geometry: f.geometry,
        })),
      },
    } as never,
    LAND_QUANTIZATION,
  );
  return {
    type: 'Topology',
    objects: { lakes: (topo as unknown as { objects: { lakes: unknown } }).objects.lakes },
    arcs: (topo as unknown as { arcs: unknown }).arcs,
    ...((topo as unknown as { bbox?: unknown }).bbox
      ? { bbox: (topo as unknown as { bbox: unknown }).bbox }
      : {}),
    ...((topo as unknown as { transform?: unknown }).transform
      ? { transform: (topo as unknown as { transform: unknown }).transform }
      : {}),
  };
}

function mergeLandAndLakes(
  landGeom: GeoJsonGeometry,
  lakes: GeoJsonFeatureCollection,
): Record<string, unknown> {
  const topo = topology(
    {
      land: { type: 'Feature', properties: {}, geometry: landGeom },
      lakes: {
        type: 'FeatureCollection',
        features: lakes.features.map((f) => ({
          type: 'Feature',
          properties: {},
          geometry: f.geometry,
        })),
      },
    } as never,
    LAND_QUANTIZATION,
  );
  const objects = (topo as unknown as { objects: Record<string, unknown> }).objects;
  return {
    type: 'Topology',
    objects: {
      land: objects.land,
      lakes: objects.lakes,
    },
    arcs: (topo as unknown as { arcs: unknown }).arcs,
    ...((topo as unknown as { bbox?: unknown }).bbox
      ? { bbox: (topo as unknown as { bbox: unknown }).bbox }
      : {}),
    ...((topo as unknown as { transform?: unknown }).transform
      ? { transform: (topo as unknown as { transform: unknown }).transform }
      : {}),
  };
}

function clipLand(scale: '10m', bounds: ReturnType<typeof expandRegionBounds>): GeoJsonGeometry {
  const collection = landFeatureCollection(scale);
  const polygons: unknown[] = [];
  for (const item of collection.features) {
    if (!item.geometry) continue;
    const clipped = clipGeometry(item.geometry, bounds);
    if (!clipped) continue;
    if (clipped.type === 'Polygon') polygons.push(clipped.coordinates);
    else if (clipped.type === 'MultiPolygon') {
      for (const poly of clipped.coordinates as unknown[]) polygons.push(poly);
    }
  }
  if (polygons.length === 0) {
    throw new Error('после обрезки не осталось суши');
  }
  return { type: 'MultiPolygon', coordinates: polygons };
}

export function buildWorldLand50m(): Record<string, unknown> {
  return landOnlyTopology(loadWorldAtlasLand('50m'), 'world-atlas/land-50m.json');
}

export function buildWorldLakes50m(): Record<string, unknown> {
  return lakesToTopology(loadLakes('50m'));
}

export function buildRegionMap(regionId: MapRegionId): Record<string, unknown> {
  if (regionId === 'world') {
    throw new Error('регион world собирается отдельно');
  }
  const region = getMapRegion(regionId);
  const bounds = expandRegionBounds(region.bounds, region.clipMarginDeg);
  const land = clipLand('10m', bounds);
  const lakes = clipFeatureCollection(loadLakes('10m'), bounds);
  return mergeLandAndLakes(land, lakes);
}

export function buildAllMaps(): { worldLand: string; worldLakes: string; regions: string[] } {
  fs.mkdirSync(MAPS_DIR, { recursive: true });

  const worldLand = buildWorldLand50m();
  const worldLakes = buildWorldLakes50m();
  fs.writeFileSync(path.join(DATA_DIR, 'land-50m.json'), `${JSON.stringify(worldLand)}\n`, 'utf8');
  fs.writeFileSync(path.join(DATA_DIR, 'lakes-50m.json'), `${JSON.stringify(worldLakes)}\n`, 'utf8');

  const regions: string[] = [];
  for (const id of MAP_REGION_IDS) {
    if (id === 'world') continue;
    const topo = buildRegionMap(id);
    fs.writeFileSync(path.join(MAPS_DIR, `${id}.json`), `${JSON.stringify(topo)}\n`, 'utf8');
    regions.push(id);
  }

  const stale110 = path.join(DATA_DIR, 'land-110m.json');
  if (fs.existsSync(stale110)) fs.unlinkSync(stale110);

  return { worldLand: 'land-50m.json', worldLakes: 'lakes-50m.json', regions };
}
