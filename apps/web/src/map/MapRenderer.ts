// Императивный рендерер карты (мир или регион, D26) поверх SVG + d3-geo.
// Жёсткий инвариант (ограничение №1): рендерит только сушу и озёра,
// никаких государственных границ или слоёв стран.
// Стратегия «expand» (D32): SVG всегда размером с контейнер (ResizeObserver), viewBox — в реальных
// CSS px, проекция вписывается в этот прямоугольник заново при каждом изменении размера.

import {
  getMapRegion,
  regionCrossesAntimeridian,
  type GeoPoint,
  type MapRegionId,
  type MapStyle,
  type Px,
} from '@geo/shared';
import { WORLD_MAP_GEOMETRY, type MapGeometry } from './geometry.js';
import {
  geoCircle,
  geoGraticule,
  geoGraticule10,
  geoPath,
  type GeoPermissibleObjects,
} from 'd3-geo';
import { getMapPalette } from './palettes.js';
import { createMapProjection, type MapProjectionAdapter } from './projections.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
// Запасной размер, пока контейнер не размечен (jsdom, скрытый элемент)
export const DEFAULT_MAP_WIDTH = 800;
export const DEFAULT_MAP_HEIGHT = 400;

export interface MapSize {
  width: number;
  height: number;
}

function roundPx(value: number): number {
  return Math.round(value * 100) / 100;
}

export function measureMapContainer(container: HTMLElement, fallback: MapSize): MapSize {
  const rect = container.getBoundingClientRect();
  let w = rect.width;
  let h = rect.height;
  if (!(w > 0 && h > 0)) {
    w = container.clientWidth;
    h = container.clientHeight;
  }
  if (!(w > 0 && h > 0)) return { ...fallback };
  return { width: roundPx(w), height: roundPx(h) };
}

// Суша мира 50m без границ государств (D52). Регионы передают свою геометрию в options.
export const LAND_FEATURE: GeoPermissibleObjects = WORLD_MAP_GEOMETRY.land;

const WORLD_GRATICULE_GEOMETRY: GeoPermissibleObjects = geoGraticule10();
const SPHERE_GEOMETRY: GeoPermissibleObjects = { type: 'Sphere' };

// На региональной карте сетка мельче, а её охват ограничен окрестностью рамки региона
const REGION_GRATICULE_STEP_DEG = 5;
const REGION_GRATICULE_MARGIN_DEG = 30;

const DEFAULT_PERFECT_RADIUS_KM = 150;
const EARTH_RADIUS_KM = 6371.0088;

function kmToDegrees(km: number): number {
  return (km / EARTH_RADIUS_KM) * (180 / Math.PI);
}

function buildGraticule(regionId: MapRegionId): GeoPermissibleObjects {
  if (regionId === 'world') return WORLD_GRATICULE_GEOMETRY;
  const { bounds } = getMapRegion(regionId);
  const { west, south, east, north } = bounds;
  const m = REGION_GRATICULE_MARGIN_DEG;
  // geoGraticule не умеет рамку через 180° — рисуем сетку целиком, проекция обрежет экран
  if (regionCrossesAntimeridian(bounds)) {
    return geoGraticule().step([REGION_GRATICULE_STEP_DEG, REGION_GRATICULE_STEP_DEG])();
  }
  return geoGraticule()
    .extent([
      [Math.max(-180, west - m), Math.max(-85, south - m)],
      [Math.min(180, east + m), Math.min(85, north + m)],
    ])
    .step([REGION_GRATICULE_STEP_DEG, REGION_GRATICULE_STEP_DEG])();
}

export interface MapMarkerPair {
  label?: string;
  tap?: GeoPoint | null;
  target: GeoPoint;
  showLine?: boolean;
  showRing?: boolean;
}

export interface MapMarker {
  tap?: GeoPoint | null;
  target?: GeoPoint | null;
  showLine?: boolean;
  pairs?: MapMarkerPair[];
}

export interface MapRenderOptions {
  width?: number;
  height?: number;
  markers?: MapMarker;
  region?: MapRegionId;
  geometry?: MapGeometry;
  // Радиус кольца «идеального попадания» вокруг цели (из параметров очков раунда)
  perfectRadiusKm?: number;
  onTap?: (geo: GeoPoint, px: Px) => void;
}

export interface MapRendererInstance {
  toGeo(px: Px): GeoPoint | null;
  toPx(geo: GeoPoint): Px | null;
  // Точка на экране (clientX/clientY) — для e2e-тапа ровно в цель
  toClient(geo: GeoPoint): Px | null;
  getSize(): MapSize;
  setMarkers(markers: MapMarker): void;
  setGeometry(geometry: MapGeometry): void;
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
    const region: MapRegionId = options.region ?? 'world';
    let geometry: MapGeometry = options.geometry ?? WORLD_MAP_GEOMETRY;
    const fallbackSize: MapSize = {
      width: options.width ?? DEFAULT_MAP_WIDTH,
      height: options.height ?? DEFAULT_MAP_HEIGHT,
    };
    let { width, height } = measureMapContainer(container, fallbackSize);
    let currentStyle: MapStyle = { ...initialStyle };
    let currentMarkers: MapMarker = options.markers ? { ...options.markers } : {};
    const graticuleGeometry = buildGraticule(region);
    const perfectRadiusDeg = kmToDegrees(
      options.perfectRadiusKm && options.perfectRadiusKm > 0
        ? options.perfectRadiusKm
        : DEFAULT_PERFECT_RADIUS_KM,
    );
    let adapter: MapProjectionAdapter = createMapProjection(
      currentStyle.projection,
      width,
      height,
      undefined,
      region,
    );

    container.innerHTML = '';

    // preserveAspectRatio="none": viewBox всегда совпадает с размером SVG, без вписывания и центрирования.
    // Абсолютное позиционирование — чтобы размер SVG не влиял на размер контейнера (иначе петля ResizeObserver)
    const svg = createSvgElement('svg', {
      'data-testid': 'world-map-svg',
      'data-region': region,
      preserveAspectRatio: 'none',
      role: 'img',
      'aria-label': 'Map without political borders',
    });
    svg.style.position = 'absolute';
    svg.style.top = '0';
    svg.style.left = '0';
    // Пока ResizeObserver не перевписал viewBox после поворота, SVG всё равно заполняет сцену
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

    const lakesPath = createSvgElement('path', {
      'data-layer': 'lakes',
      'stroke-width': 0.6,
      'stroke-linejoin': 'round',
    });

    const markersGroup = createSvgElement('g', {
      'data-layer': 'markers',
    });

    svg.appendChild(spherePath);
    svg.appendChild(graticulePath);
    svg.appendChild(landPath);
    svg.appendChild(lakesPath);
    svg.appendChild(markersGroup);
    container.appendChild(svg);

    function renderPathsAndColors(): void {
      const palette = getMapPalette(currentStyle.palette);
      const pathGen = geoPath(adapter.projection);

      spherePath.setAttribute('d', pathGen(SPHERE_GEOMETRY) ?? '');
      spherePath.setAttribute('fill', palette.oceanFill);
      spherePath.setAttribute('stroke', palette.oceanStroke);

      graticulePath.setAttribute('d', pathGen(graticuleGeometry) ?? '');
      graticulePath.setAttribute('stroke', palette.graticuleStroke);

      landPath.setAttribute('d', pathGen(geometry.land) ?? '');
      landPath.setAttribute('fill', palette.landFill);
      landPath.setAttribute('stroke', palette.landStroke);

      lakesPath.setAttribute('d', pathGen(geometry.lakes) ?? '');
      lakesPath.setAttribute('fill', palette.oceanFill);
      lakesPath.setAttribute('stroke', palette.landStroke);
    }

    function renderSinglePair(
      pair: MapMarkerPair,
      palette: ReturnType<typeof getMapPalette>,
      pathGen: ReturnType<typeof geoPath>,
      isCompact: boolean,
    ): void {
      const tapGeo = pair.tap ?? null;
      const targetGeo = pair.target;
      const tapPx = tapGeo ? adapter.toPx(tapGeo) : null;
      const targetPx = adapter.toPx(targetGeo);

      const shouldShowLine =
        (pair.showLine ?? true) && Boolean(tapGeo && targetGeo && tapPx && targetPx);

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
            'stroke-width': isCompact ? 1.5 : 2,
            'stroke-dasharray': isCompact ? '3 3' : '5 4',
            'stroke-linecap': 'round',
            'stroke-opacity': isCompact ? 0.85 : 1,
          });
          markersGroup.appendChild(lineEl);
        }
      }

      if (targetGeo && targetPx) {
        if (pair.showRing ?? !isCompact) {
          const circleGeo = geoCircle()
            .center([targetGeo.lon, targetGeo.lat])
            .radius(perfectRadiusDeg)();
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
        }

        const targetGroup = createSvgElement('g', {
          'data-marker': 'target',
          transform: `translate(${targetPx.x.toFixed(2)}, ${targetPx.y.toFixed(2)})`,
        });

        const outerCircle = createSvgElement('circle', {
          r: isCompact ? 5.5 : 7,
          fill: palette.targetPinColor,
          stroke: '#ffffff',
          'stroke-width': isCompact ? 1.5 : 2,
        });
        targetGroup.appendChild(outerCircle);

        if (pair.label) {
          const textEl = createSvgElement('text', {
            x: 0,
            y: -8,
            'text-anchor': 'middle',
            fill: '#ffffff',
            stroke: '#04101c',
            'stroke-width': 2.5,
            'paint-order': 'stroke',
            'font-size': 10,
            'font-weight': 800,
          });
          textEl.textContent = pair.label;
          targetGroup.appendChild(textEl);
        } else {
          const innerDot = createSvgElement('circle', {
            r: 2.5,
            fill: '#ffffff',
          });
          targetGroup.appendChild(innerDot);
        }

        markersGroup.appendChild(targetGroup);
      }

      if (tapGeo && tapPx) {
        const tapGroup = createSvgElement('g', {
          'data-marker': 'tap',
          transform: `translate(${tapPx.x.toFixed(2)}, ${tapPx.y.toFixed(2)})`,
        });

        const outerCircle = createSvgElement('circle', {
          r: isCompact ? 4.5 : 6,
          fill: palette.tapPinColor,
          stroke: '#ffffff',
          'stroke-width': isCompact ? 1.5 : 2,
        });
        const centerDot = createSvgElement('circle', {
          r: isCompact ? 1.5 : 2,
          fill: '#ffffff',
        });

        tapGroup.appendChild(outerCircle);
        tapGroup.appendChild(centerDot);
        markersGroup.appendChild(tapGroup);
      }
    }

    function renderMarkers(): void {
      markersGroup.innerHTML = '';
      const palette = getMapPalette(currentStyle.palette);
      const pathGen = geoPath(adapter.projection);

      if (currentMarkers.pairs && currentMarkers.pairs.length > 0) {
        for (const pair of currentMarkers.pairs) {
          renderSinglePair(pair, palette, pathGen, true);
        }
        return;
      }

      if (currentMarkers.target) {
        renderSinglePair(
          {
            tap: currentMarkers.tap ?? null,
            target: currentMarkers.target,
            showLine: currentMarkers.showLine ?? true,
            showRing: true,
          },
          palette,
          pathGen,
          false,
        );
      } else if (currentMarkers.tap) {
        const tapPx = adapter.toPx(currentMarkers.tap);
        if (tapPx) {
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
          tapGroup.appendChild(outerCircle);
          markersGroup.appendChild(tapGroup);
        }
      }
    }

    // Обычно масштаб 1:1 (SVG размером с viewBox); деление по осям — на случай, если
    // размер на экране ещё не догнал viewBox (кадр между resize и перевписыванием)
    function clientToMapPx(clientX: number, clientY: number): Px {
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return { x: clientX, y: clientY };
      }
      return {
        x: (clientX - rect.left) * (width / rect.width),
        y: (clientY - rect.top) * (height / rect.height),
      };
    }

    function handleClick(event: MouseEvent): void {
      if (!options.onTap) return;
      const px = clientToMapPx(event.clientX, event.clientY);
      const geo = adapter.toGeo(px);
      if (geo) {
        options.onTap(geo, px);
      }
    }

    svg.addEventListener('click', handleClick);

    function applySize(next: MapSize): void {
      width = next.width;
      height = next.height;
      svg.setAttribute('width', String(width));
      svg.setAttribute('height', String(height));
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      adapter = createMapProjection(currentStyle.projection, width, height, undefined, region);
      renderPathsAndColors();
      renderMarkers();
    }

    function refitIfResized(): void {
      const next = measureMapContainer(container, { width, height });
      if (next.width === width && next.height === height) return;
      applySize(next);
    }

    // ResizeObserver сам схлопывает «шторм» изменений (поворот, адресная строка, клавиатура)
    // до одного вызова за кадр и срабатывает после раскладки, до отрисовки — карта
    // перевписывается в том же кадре, без мигания. Состояние (маркеры, стиль) не теряется.
    // Дополнительно слушаем window.resize: после поворота баннер «поверните телефон»
    // снимается следующим кадром React, и одного колбэка ResizeObserver иногда мало.
    let resizeObserver: ResizeObserver | null = null;
    let pendingFrame: number | null = null;
    const scheduleRefit = (): void => {
      if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
        refitIfResized();
        return;
      }
      if (pendingFrame !== null) return;
      pendingFrame = window.requestAnimationFrame(() => {
        pendingFrame = null;
        refitIfResized();
        // Второй кадр — контейнер уже без баннера поворота
        window.requestAnimationFrame(() => {
          refitIfResized();
        });
      });
    };
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(scheduleRefit);
      resizeObserver.observe(container);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', scheduleRefit);
      window.visualViewport?.addEventListener('resize', scheduleRefit);
    }

    applySize({ width, height });

    return {
      toGeo(px: Px): GeoPoint | null {
        return adapter.toGeo(px);
      },
      toPx(geo: GeoPoint): Px | null {
        return adapter.toPx(geo);
      },
      toClient(geo: GeoPoint): Px | null {
        const px = adapter.toPx(geo);
        if (!px) return null;
        const rect = svg.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;
        return {
          x: rect.left + px.x * (rect.width / width),
          y: rect.top + px.y * (rect.height / height),
        };
      },
      getSize(): MapSize {
        return { width, height };
      },
      setMarkers(markers: MapMarker): void {
        currentMarkers = { ...markers };
        renderMarkers();
      },
      setGeometry(next: MapGeometry): void {
        geometry = next;
        renderPathsAndColors();
        renderMarkers();
      },
      updateStyle(nextStyle: MapStyle): void {
        const projectionChanged = nextStyle.projection !== currentStyle.projection;
        currentStyle = { ...nextStyle };
        if (projectionChanged) {
          adapter = createMapProjection(
            currentStyle.projection,
            width,
            height,
            undefined,
            region,
          );
        }
        renderPathsAndColors();
        renderMarkers();
      },
      destroy(): void {
        resizeObserver?.disconnect();
        if (typeof window !== 'undefined') {
          window.removeEventListener('resize', scheduleRefit);
          window.visualViewport?.removeEventListener('resize', scheduleRefit);
          if (pendingFrame !== null) window.cancelAnimationFrame(pendingFrame);
        }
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
