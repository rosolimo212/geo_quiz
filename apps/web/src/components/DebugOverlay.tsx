// Оверлей диагностики вёрстки на реальном устройстве (D32): включается адресом с ?debug=1 или #debug.
// Полупрозрачный, в левом верхнем углу, не перехватывает тапы. Текст — для разработчика, без i18n.

import { useEffect, useState } from 'react';
import {
  checkLayoutInvariants,
  collectLayoutSnapshot,
  formatLayoutSnapshot,
  STAGE_SELECTOR,
} from '../layout-probe.js';

const REFRESH_MS = 500;

export function isDebugOverlayEnabled(loc: Pick<Location, 'search' | 'hash'> = window.location): boolean {
  const params = new URLSearchParams(loc.search);
  return params.get('debug') === '1' || /^#debug\b/.test(loc.hash);
}

function readLines(): string[] {
  const snapshot = collectLayoutSnapshot();
  const isGame = document.querySelector(STAGE_SELECTOR) !== null;
  const violations = checkLayoutInvariants(snapshot, isGame);
  return [
    ...formatLayoutSnapshot(snapshot),
    violations.length === 0 ? 'layout OK' : `LAYOUT: ${violations.join(' | ')}`,
  ];
}

export function DebugOverlay() {
  const [lines, setLines] = useState<string[]>(() => readLines());

  useEffect(() => {
    const update = () => setLines(readLines());
    // Смена экрана и перевписывание карты не дают событий окна — дополнительно опрашиваем
    const intervalId = window.setInterval(update, REFRESH_MS);
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    window.visualViewport?.addEventListener('resize', update);
    update();
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      window.visualViewport?.removeEventListener('resize', update);
    };
  }, []);

  return (
    <pre data-testid="debug-overlay" className="debug-overlay" aria-hidden="true">
      {lines.join('\n')}
    </pre>
  );
}
