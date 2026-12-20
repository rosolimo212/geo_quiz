// React-обёртка вокруг императивного MapRenderer для экрана игры и превью в настройках.

import type { GeoPoint, MapRegionId, MapStyle } from '@geo/shared';
import { useEffect, useRef } from 'react';
import { MapRenderer, type MapMarker, type MapRendererInstance } from './MapRenderer.js';

export interface WorldMapProps {
  style: MapStyle;
  markers?: MapMarker;
  region?: MapRegionId;
  perfectRadiusKm?: number;
  interactive?: boolean;
  onMapTap?: (geo: GeoPoint) => void;
  className?: string;
}

export function WorldMap({
  style,
  markers,
  region = 'world',
  perfectRadiusKm,
  interactive = true,
  onMapTap,
  className,
}: WorldMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<MapRendererInstance | null>(null);
  const onMapTapRef = useRef<WorldMapProps['onMapTap']>(onMapTap);
  const interactiveRef = useRef<boolean>(interactive);

  onMapTapRef.current = onMapTap;
  interactiveRef.current = interactive;

  // Инициализация SVG-рендерера; при смене региона или радиуса кольца карта пересоздаётся
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const instance = MapRenderer.render(container, style, {
      markers,
      region,
      perfectRadiusKm,
      onTap: (geo) => {
        if (interactiveRef.current && onMapTapRef.current) {
          onMapTapRef.current(geo);
        }
      },
    });
    rendererRef.current = instance;

    return () => {
      instance.destroy();
      rendererRef.current = null;
    };
    // Стили и маркеры обновляются отдельными эффектами без пересоздания DOM
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [region, perfectRadiusKm]);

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
}
