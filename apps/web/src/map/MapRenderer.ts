// Императивный рендерер карты мира поверх SVG + d3-geo.
// Жёсткий инвариант (ограничение №1): рендерит ТОЛЬКО береговую линию суши (objects.land),
// никаких государственных границ или слоёв стран.

import { land110m } from '@geo/content';
import type { GeoPoint, MapStyle, Px } from '@geo/shared';
import { geoCircle, geoGraticule10, geoPath, type GeoPermissibleObjects } from 'd3-geo';
import { feature } from 'topojson-client';
import type { Topology } from 'topojson-specification';
import { getMapPalette } from './palettes.js';
import { createMapProjection, type MapProjectionAdapter } from './projections.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
export const DEFAULT_MAP_WIDTH = 800;
export const DEFAULT_MAP_HEIGHT = 400;

// Извлекаем геометрию суши один раз при инициализации модуля (без границ государств!)
const LAND_FEATURE: GeoPermissibleObjects = feature(
  land110m as unknown as Topology,
  land110m.objects.land as unknown as Topology['objects'][string],
) as unknown as GeoPermissibleObjects;

const GRATICULE_GEOMETRY: GeoPermissibleObjects = geoGraticule10();
const SPHERE_GEOMETRY: GeoPermissibleObjects = { type: 'Sphere' };

// Угловой радиус зоны идеального попадания (150 км на сфере радиуса 6371 км в градусах)
const PERFECT_RADIUS_DEG = (150 / 6371.0088) * (180 / Math.PI);

export interface MapMarker {
  tap?: GeoPoint | null;
  target?: GeoPoint | null;
  showLine?: boolean;
}

export interface MapRenderOptions {
  width?: number;
  height?: number;
  markers?: MapMarker;
  onTap?: (geo: GeoPoint, px: Px) => void;
}

export interface MapRendererInstance {
  toGeo(px: Px): GeoPoint | null;
  toPx(geo: GeoPoint): Px | null;
  setMarkers(markers: MapMarker): void;
  updateStyle(style: MapStyle): void;
  destroy(): void;
}

function createSvgElement<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

export const MapRenderer = {
  render(
    container: HTMLElement,
    initialStyle: MapStyle,
    options: MapRenderOptions = {},
  ): MapRendererInstance {
    const width = options.width ?? DEFAULT_MAP_WIDTH;
    const height = options.height ?? DEFAULT_MAP_HEIGHT;
    let currentStyle: MapStyle = { ...initialStyle };
    let currentMarkers: MapMarker = options.markers ? { ...options.markers } : {};
    let adapter: MapProjectionAdapter = createMapProjection(
      currentStyle.projection,
      width,
      height,
    );

    container.innerHTML = '';

    const svg = createSvgElement('svg', {
      'data-testid': 'world-map-svg',
      viewBox: `0 0 ${width} ${height}`,
      preserveAspectRatio: 'xMidYMid meet',
      role: 'img',
      'aria-label': 'World map without political borders',
    });
    svg.style.width = '100%';
    svg.style.height = '100%';
    svg.style.display = 'block';
    svg.style.userSelect = 'none';
    svg.style.touchAction = 'manipulation';
    if (options.onTap) {
      svg.style.cursor = 'crosshair';
    }

    const spherePath = createSvgElement('path', {
      'data-layer': 'sphere',
      'stroke-width': 1.2,
    });

    const graticulePath = createSvgElement('path', {
      'data-layer': 'graticule',
      fill: 'none',
      'stroke-width': 0.6,
    });

    const landPath = createSvgElement('path', {
      'data-layer': 'land',
      'stroke-width': 0.8,
      'stroke-linejoin': 'round',
    });

    const markersGroup = createSvgElement('g', {
      'data-layer': 'markers',
    });

    svg.appendChild(spherePath);
    svg.appendChild(graticulePath);
    svg.appendChild(landPath);
    svg.appendChild(markersGroup);
    container.appendChild(svg);

    function renderPathsAndColors(): void {
      const palette = getMapPalette(currentStyle.palette);
      const pathGen = geoPath(adapter.projection);

      spherePath.setAttribute('d', pathGen(SPHERE_GEOMETRY) ?? '');
      spherePath.setAttribute('fill', palette.oceanFill);
      spherePath.setAttribute('stroke', palette.oceanStroke);

      graticulePath.setAttribute('d', pathGen(GRATICULE_GEOMETRY) ?? '');
      graticulePath.setAttribute('stroke', palette.graticuleStroke);

      landPath.setAttribute('d', pathGen(LAND_FEATURE) ?? '');
      landPath.setAttribute('fill', palette.landFill);
      landPath.setAttribute('stroke', palette.landStroke);
    }

    function renderMarkers(): void {
      markersGroup.innerHTML = '';
      const palette = getMapPalette(currentStyle.palette);
      const pathGen = geoPath(adapter.projection);

      const tapGeo = currentMarkers.tap ?? null;
      const targetGeo = currentMarkers.target ?? null;
      const tapPx = tapGeo ? adapter.toPx(tapGeo) : null;
      const targetPx = targetGeo ? adapter.toPx(targetGeo) : null;

      // Линия/дуга между точкой тапа и правильным ответом
      const shouldShowLine =
        (currentMarkers.showLine ?? true) && Boolean(tapGeo && targetGeo && tapPx && targetPx);

      if (shouldShowLine && tapGeo && targetGeo && tapPx && targetPx) {
        const arcFeature: GeoPermissibleObjects = {
          type: 'LineString',
          coordinates: [
            [tapGeo.lon, tapGeo.lat],
            [targetGeo.lon, targetGeo.lat],
          ],
        };
        const arcD = pathGen(arcFeature);
        if (arcD) {
          const lineEl = createSvgElement('path', {
            'data-marker': 'distance-line',
            d: arcD,
            fill: 'none',
            stroke: palette.lineColor,
            'stroke-width': 2,
            'stroke-dasharray': '5 4',
            'stroke-linecap': 'round',
          });
          markersGroup.appendChild(lineEl);
        }
      }

      // Кольцо perfectRadius вокруг правильного ответа и пин цели
      if (targetGeo && targetPx) {
        const circleGeo = geoCircle()
          .center([targetGeo.lon, targetGeo.lat])
          .radius(PERFECT_RADIUS_DEG)();
        const circleD = pathGen(circleGeo);
        if (circleD) {
          const ringEl = createSvgElement('path', {
            'data-marker': 'perfect-ring',
            d: circleD,
            fill: palette.targetPinColor,
            'fill-opacity': 0.18,
            stroke: palette.targetPinColor,
            'stroke-width': 1.2,
            'stroke-opacity': 0.75,
          });
          markersGroup.appendChild(ringEl);
        }

        const targetGroup = createSvgElement('g', {
          'data-marker': 'target',
          transform: `translate(${targetPx.x.toFixed(2)}, ${targetPx.y.toFixed(2)})`,
        });

        const outerCircle = createSvgElement('circle', {
          r: 7,
          fill: palette.targetPinColor,
          stroke: '#ffffff',
          'stroke-width': 2,
        });
        const innerDot = createSvgElement('circle', {
          r: 2.5,
          fill: '#ffffff',
        });

        targetGroup.appendChild(outerCircle);
        targetGroup.appendChild(innerDot);
        markersGroup.appendChild(targetGroup);
      }

      // Пин ответа игрока (tap)
      if (tapGeo && tapPx) {
        const tapGroup = createSvgElement('g', {
          'data-marker': 'tap',
          transform: `translate(${tapPx.x.toFixed(2)}, ${tapPx.y.toFixed(2)})`,
        });

        const outerCircle = createSvgElement('circle', {
          r: 6,
          fill: palette.tapPinColor,
          stroke: '#ffffff',
          'stroke-width': 2,
        });
        const centerDot = createSvgElement('circle', {
          r: 2,
          fill: '#ffffff',
        });

        tapGroup.appendChild(outerCircle);
        tapGroup.appendChild(centerDot);
        markersGroup.appendChild(tapGroup);
      }
    }

    function clientEventToViewBoxPx(event: MouseEvent): Px {
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return { x: event.clientX, y: event.clientY };
      }

      // Учитываем preserveAspectRatio="xMidYMid meet" при переводе экранных координат во внутренние viewBox
      const scaleX = width / rect.width;
      const scaleY = height / rect.height;
      const scale = Math.max(scaleX, scaleY);
      const renderedWidth = width / scale;
      const renderedHeight = height / scale;
      const offsetX = (rect.width - renderedWidth) / 2;
      const offsetY = (rect.height - renderedHeight) / 2;

      const x = (event.clientX - rect.left - offsetX) * scale;
      const y = (event.clientY - rect.top - offsetY) * scale;
      return { x, y };
    }

    function handleClick(event: MouseEvent): void {
      if (!options.onTap) return;
      const px = clientEventToViewBoxPx(event);
      const geo = adapter.toGeo(px);
      if (geo) {
        options.onTap(geo, px);
      }
    }

    svg.addEventListener('click', handleClick);

    renderPathsAndColors();
    renderMarkers();

    return {
      toGeo(px: Px): GeoPoint | null {
        return adapter.toGeo(px);
      },
      toPx(geo: GeoPoint): Px | null {
        return adapter.toPx(geo);
      },
      setMarkers(markers: MapMarker): void {
        currentMarkers = { ...markers };
        renderMarkers();
      },
      updateStyle(nextStyle: MapStyle): void {
        const projectionChanged = nextStyle.projection !== currentStyle.projection;
        currentStyle = { ...nextStyle };
        if (projectionChanged) {
          adapter = createMapProjection(currentStyle.projection, width, height);
        }
        renderPathsAndColors();
        renderMarkers();
      },
      destroy(): void {
        svg.removeEventListener('click', handleClick);
        if (svg.parentNode === container) {
          container.removeChild(svg);
        } else {
          container.innerHTML = '';
        }
      },
    };
  },
};
