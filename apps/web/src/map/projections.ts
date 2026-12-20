// Фабрика картографических проекций d3-geo с прямым (toPx) и обратным (toGeo) преобразованием.

import { isValidGeoPoint, type GeoPoint, type ProjectionName, type Px } from '@geo/shared';
import { geoEquirectangular, geoNaturalEarth1, type GeoProjection } from 'd3-geo';
// В d3-geo-projection нет официальных @types, поэтому описываем сигнатуру конструктора явно
// @ts-expect-error d3-geo-projection не поставляет .d.ts
import { geoRobinson as rawGeoRobinson } from 'd3-geo-projection';

const geoRobinson = rawGeoRobinson as () => GeoProjection;

export interface MapProjectionAdapter {
  projection: GeoProjection;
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

export function createMapProjection(
  projectionName: ProjectionName,
  width: number,
  height: number,
  padding = 8,
): MapProjectionAdapter {
  const projection = buildD3Projection(projectionName);
  projection.fitExtent(
    [
      [padding, padding],
      [width - padding, height - padding],
    ],
    { type: 'Sphere' },
  );

  return {
    projection,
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
