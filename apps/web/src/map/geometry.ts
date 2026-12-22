// Геометрия карты: мир 50m сразу, регионы 10m подгружаются по требованию (D52, D53).

import { lakes50m, land50m, loadRegionMapTopology, type RegionMapTopology } from '@geo/content';
import type { MapRegionId } from '@geo/shared';
import type { GeoPermissibleObjects } from 'd3-geo';
import { feature } from 'topojson-client';
import type { Topology } from 'topojson-specification';

export interface MapGeometry {
  land: GeoPermissibleObjects;
  lakes: GeoPermissibleObjects;
}

function topologyFeature(topo: Topology, object: Topology['objects'][string]): GeoPermissibleObjects {
  return feature(topo, object) as unknown as GeoPermissibleObjects;
}

function worldGeometry(): MapGeometry {
  return {
    land: topologyFeature(
      land50m as unknown as Topology,
      land50m.objects.land as unknown as Topology['objects'][string],
    ),
    lakes: topologyFeature(
      lakes50m as unknown as Topology,
      lakes50m.objects.lakes as unknown as Topology['objects'][string],
    ),
  };
}

function regionGeometry(topo: RegionMapTopology): MapGeometry {
  return {
    land: topologyFeature(
      topo as unknown as Topology,
      topo.objects.land as unknown as Topology['objects'][string],
    ),
    lakes: topologyFeature(
      topo as unknown as Topology,
      topo.objects.lakes as unknown as Topology['objects'][string],
    ),
  };
}

export const WORLD_MAP_GEOMETRY: MapGeometry = worldGeometry();

const regionCache = new Map<MapRegionId, Promise<MapGeometry>>();

export function loadMapGeometry(region: MapRegionId = 'world'): Promise<MapGeometry> {
  if (region === 'world') return Promise.resolve(WORLD_MAP_GEOMETRY);
  const cached = regionCache.get(region);
  if (cached) return cached;
  const pending = loadRegionMapTopology(region).then(regionGeometry);
  regionCache.set(region, pending);
  return pending;
}
