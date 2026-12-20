// Фабрика картографических проекций d3-geo с прямым (toPx) и обратным (toGeo) преобразованием.
// Для карты мира используется проекция из настроек игрока; для регионов (D26) — коническая.

import {
  getMapRegion,
  isValidGeoPoint,
  type GeoPoint,
  type MapRegionId,
  type ProjectionName,
  type Px,
} from '@geo/shared';
import {
  geoConicConformal,
  geoEquirectangular,
  geoNaturalEarth1,
  type GeoProjection,
} from 'd3-geo';
// В d3-geo-projection нет официальных @types, поэтому описываем сигнатуру конструктора явно
// @ts-expect-error d3-geo-projection не поставляет .d.ts
import { geoRobinson as rawGeoRobinson } from 'd3-geo-projection';

const geoRobinson = rawGeoRobinson as () => GeoProjection;

// Шаг уплотнения рамки региона в градусах: прямые стороны bbox на конической проекции
// становятся дугами, поэтому вписываем не 4 угла, а точки вдоль всех сторон
const REGION_EDGE_STEP_DEG = 2.5;

export interface MapProjectionAdapter {
  projection: GeoProjection;
  region: MapRegionId;
  toPx(geo: GeoPoint): Px | null;
  toGeo(px: Px): GeoPoint | null;
}

function buildD3Projection(projectionName: ProjectionName): GeoProjection {
  switch (projectionName) {
    case 'equirectangular':
      return geoEquirectangular();
    case 'robinson':
      return geoRobinson();
    case 'naturalEarth1':
    default:
      return geoNaturalEarth1();
  }
}

// Рамка региона как MultiPoint из точек вдоль сторон bbox (MultiPoint не зависит от
// направления обхода, в отличие от Polygon на сфере в d3-geo)
export interface RegionFrame {
  type: 'MultiPoint';
  coordinates: Array<[number, number]>;
}

export function buildRegionFrame(regionId: MapRegionId): RegionFrame {
  const { west, south, east, north } = getMapRegion(regionId).bounds;
  const coordinates: Array<[number, number]> = [];
  const lonSteps = Math.max(1, Math.ceil((east - west) / REGION_EDGE_STEP_DEG));
  const latSteps = Math.max(1, Math.ceil((north - south) / REGION_EDGE_STEP_DEG));
  for (let i = 0; i <= lonSteps; i++) {
    const lon = west + ((east - west) * i) / lonSteps;
    coordinates.push([lon, south], [lon, north]);
  }
  for (let j = 1; j < latSteps; j++) {
    const lat = south + ((north - south) * j) / latSteps;
    coordinates.push([west, lat], [east, lat]);
  }
  return { type: 'MultiPoint', coordinates };
}

// Регионы рисуем в равноугольной конической проекции Ламберта (как EPSG:3034 для Европы):
// форма стран узнаваема, меридианы сходятся к полюсу, искажения на широтах 35–70° малы.
// Стандартные параллели — на 1/6 и 5/6 высоты рамки, центральный меридиан — середина рамки.
// Проекция из настроек игрока здесь не применяется: псевдоцилиндрические проекции мира
// заметно растягивают Европу по горизонтали при крупном масштабе.
function buildRegionProjection(regionId: MapRegionId): GeoProjection {
  const { west, south, east, north } = getMapRegion(regionId).bounds;
  const centerLon = (west + east) / 2;
  const span = north - south;
  const parallels: [number, number] = [south + span / 6, north - span / 6];
  return geoConicConformal().rotate([-centerLon, 0]).parallels(parallels);
}

export function createMapProjection(
  projectionName: ProjectionName,
  width: number,
  height: number,
  padding = 8,
  regionId: MapRegionId = 'world',
): MapProjectionAdapter {
  const isWorld = regionId === 'world';
  const projection = isWorld ? buildD3Projection(projectionName) : buildRegionProjection(regionId);

  if (isWorld) {
    projection.fitExtent(
      [
        [padding, padding],
        [width - padding, height - padding],
      ],
      { type: 'Sphere' },
    );
  } else {
    projection.fitExtent(
      [
        [padding, padding],
        [width - padding, height - padding],
      ],
      buildRegionFrame(regionId),
    );
    // Суша за пределами рамки видна до краёв экрана, но не рисуется за его пределами
    projection.clipExtent([
      [0, 0],
      [width, height],
    ]);
  }

  return {
    projection,
    region: regionId,
    toPx(geo: GeoPoint): Px | null {
      if (!isValidGeoPoint(geo)) {
        return null;
      }
      const projected = projection([geo.lon, geo.lat]);
      if (!projected) {
        return null;
      }
      const [x, y] = projected;
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        return null;
      }
      return { x, y };
    },
    toGeo(px: Px): GeoPoint | null {
      if (!px || !Number.isFinite(px.x) || !Number.isFinite(px.y)) {
        return null;
      }
      if (typeof projection.invert !== 'function') {
        return null;
      }
      // На региональной карте тап возможен только внутри видимой области
      if (!isWorld && (px.x < 0 || px.y < 0 || px.x > width || px.y > height)) {
        return null;
      }
      const inverted = projection.invert([px.x, px.y]);
      if (!inverted) {
        return null;
      }
      const [lon, lat] = inverted;
      // Отсекаем точки, которые d3-geo-projection может экстраполировать за пределы земного шара
      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lon) ||
        lat < -90 ||
        lat > 90 ||
        lon < -180 ||
        lon > 180
      ) {
        return null;
      }
      const candidate: GeoPoint = { lat, lon };
      return isValidGeoPoint(candidate) ? candidate : null;
    },
  };
}
