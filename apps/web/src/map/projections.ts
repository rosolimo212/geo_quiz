// Фабрика картографических проекций d3-geo с прямым (toPx) и обратным (toGeo) преобразованием.
// Для карты мира используется проекция из настроек игрока; для регионов (D26) — коническая.

import {
  getMapRegion,
  isValidGeoPoint,
  lonAtRegionFraction,
  regionCenterLon,
  regionLonSpan,
  type GeoPoint,
  type MapRegionId,
  type ProjectionName,
  type Px,
} from '@geo/shared';
import {
  geoConicConformal,
  geoEquirectangular,
  geoNaturalEarth1,
  geoPath,
  type GeoProjection,
} from 'd3-geo';
// В d3-geo-projection нет официальных @types, поэтому описываем сигнатуру конструктора явно
// @ts-expect-error d3-geo-projection не поставляет .d.ts
import { geoRobinson as rawGeoRobinson } from 'd3-geo-projection';

const geoRobinson = rawGeoRobinson as () => GeoProjection;

// Шаг уплотнения рамки региона в градусах: прямые стороны bbox на конической проекции
// становятся дугами, поэтому вписываем не 4 угла, а точки вдоль всех сторон
const REGION_EDGE_STEP_DEG = 2.5;

// Поле вокруг карты — 2% короткой стороны, но не меньше 4 и не больше 10 px
const MIN_MAP_PADDING_PX = 4;
const MAX_MAP_PADDING_PX = 10;
const MAP_PADDING_SHARE = 0.02;

export function defaultMapPadding(width: number, height: number): number {
  const byShortSide = Math.round(Math.min(width, height) * MAP_PADDING_SHARE);
  return Math.max(MIN_MAP_PADDING_PX, Math.min(MAX_MAP_PADDING_PX, byShortSide));
}

const SPHERE: { type: 'Sphere' } = { type: 'Sphere' };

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
  const { bounds } = getMapRegion(regionId);
  const { west, south, east, north } = bounds;
  const coordinates: Array<[number, number]> = [];
  const lonSteps = Math.max(1, Math.ceil(regionLonSpan(bounds) / REGION_EDGE_STEP_DEG));
  const latSteps = Math.max(1, Math.ceil((north - south) / REGION_EDGE_STEP_DEG));
  for (let i = 0; i <= lonSteps; i++) {
    const lon = lonAtRegionFraction(bounds, i / lonSteps);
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
  const { bounds } = getMapRegion(regionId);
  const { south, north } = bounds;
  const centerLon = regionCenterLon(bounds);
  const span = north - south;
  const parallels: [number, number] = [south + span / 6, north - span / 6];
  return geoConicConformal().rotate([-centerLon, 0]).parallels(parallels);
}

// Проекция вписывается в прямоугольник width×height в реальных CSS px контейнера (D32).
// Мир: земной шар целиком, по горизонтали по центру, а по вертикали прижат к верху —
// если шар упирается в ширину (экран выше 2:1), свободное место остаётся снизу, а не
// пустой полосой между HUD и картой. Регион: рамка вписана, суша и океан до краёв.
export function createMapProjection(
  projectionName: ProjectionName,
  width: number,
  height: number,
  padding = defaultMapPadding(width, height),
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
      SPHERE,
    );
    const [[, sphereTop]] = geoPath(projection).bounds(SPHERE);
    const shiftY = padding - sphereTop;
    if (Number.isFinite(shiftY) && Math.abs(shiftY) > 0.01) {
      const [tx, ty] = projection.translate();
      projection.translate([tx, ty + shiftY]);
    }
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
