// React-обёртка вокруг императивного MapRenderer для экрана игры и превью в настройках.

import type { GeoPoint, MapRegionId, MapStyle, Px } from '@geo/shared';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { setActiveGameMap } from '../invariants.js';
import { loadMapGeometry, WORLD_MAP_GEOMETRY, type MapGeometry } from './geometry.js';
import { MapRenderer, type MapMarker, type MapRendererInstance } from './MapRenderer.js';

export interface WorldMapHandle {
  toClient(geo: GeoPoint): Px | null;
}

export interface WorldMapProps {
  style: MapStyle;
  markers?: MapMarker;
  region?: MapRegionId;
  perfectRadiusKm?: number;
  interactive?: boolean;
  onMapTap?: (geo: GeoPoint) => void;
  className?: string;
  // Карта экрана игры: доступна тестам через window.__geo.targetClientPoint()
  isGameMap?: boolean;
}

export const WorldMap = forwardRef<WorldMapHandle, WorldMapProps>(function WorldMap(
  {
    style,
    markers,
    region = 'world',
    perfectRadiusKm,
    interactive = true,
    onMapTap,
    className,
    isGameMap = false,
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<MapRendererInstance | null>(null);
  const onMapTapRef = useRef<WorldMapProps['onMapTap']>(onMapTap);
  const interactiveRef = useRef<boolean>(interactive);
  // Пока региональная сетка 10m грузится, рисуем мир 50m в той же рамке — карта не пустая
  const [geometry, setGeometry] = useState<MapGeometry>(WORLD_MAP_GEOMETRY);

  onMapTapRef.current = onMapTap;
  interactiveRef.current = interactive;

  useImperativeHandle(ref, () => ({
    toClient(geo: GeoPoint): Px | null {
      return rendererRef.current?.toClient(geo) ?? null;
    },
  }));

  useEffect(() => {
    let cancelled = false;
    if (region === 'world') {
      setGeometry(WORLD_MAP_GEOMETRY);
      return;
    }
    setGeometry(WORLD_MAP_GEOMETRY);
    void loadMapGeometry(region).then((loaded) => {
      if (!cancelled) setGeometry(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [region]);

  // Инициализация SVG-рендерера; при смене региона или радиуса кольца карта пересоздаётся
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const instance = MapRenderer.render(container, style, {
      markers,
      region,
      geometry,
      perfectRadiusKm,
      onTap: (geo) => {
        if (interactiveRef.current && onMapTapRef.current) {
          onMapTapRef.current(geo);
        }
      },
    });
    rendererRef.current = instance;
    if (isGameMap) setActiveGameMap(instance);

    return () => {
      if (isGameMap) setActiveGameMap(null, instance);
      instance.destroy();
      rendererRef.current = null;
    };
    // Стили, маркеры и геометрия обновляются отдельно без пересоздания DOM
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [region, perfectRadiusKm, isGameMap]);

  useEffect(() => {
    rendererRef.current?.setGeometry(geometry);
  }, [geometry]);

  // Обновление стиля (проекции и палитры)
  useEffect(() => {
    rendererRef.current?.updateStyle(style);
  }, [style.projection, style.palette, style]);

  // Обновление маркеров тапа и правильного ответа
  useEffect(() => {
    rendererRef.current?.setMarkers(markers ?? {});
  }, [markers]);

  return (
    <div
      ref={containerRef}
      data-testid="world-map-container"
      className={className}
      style={{
        width: '100%',
        height: '100%',
        position: 'relative',
        overflow: 'hidden',
      }}
    />
  );
});
