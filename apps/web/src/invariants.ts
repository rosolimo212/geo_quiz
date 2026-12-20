// Глобальный хук инвариантов window.__geo для E2E и monkey-тестирования (раздел 6 AGENTS.md).

import {
  isPointInRegion,
  type Difficulty,
  type GeoPoint,
  type Locale,
  type MapRegionId,
  type MapStyle,
  type Px,
  type ThemeMode,
} from '@geo/shared';
import {
  checkLayoutInvariants,
  collectLayoutSnapshot,
  type GeoLayoutSnapshot,
} from './layout-probe.js';
import type { MapRendererInstance } from './map/MapRenderer.js';

export type ScreenName =
  | 'menu'
  | 'choose-theme'
  | 'game'
  | 'result'
  | 'leaderboard'
  | 'settings'
  | 'pvp';

export interface GeoRuntimeState {
  screen: ScreenName;
  locale: Locale;
  theme: ThemeMode;
  nickname: string;
  mapStyle: MapStyle;
  roundId: string | null;
  configId: string | null;
  region: MapRegionId;
  // Точка текущей цели на экране игры (для проверки «цель внутри региона карты»)
  targetPoint: GeoPoint | null;
  difficulty: Difficulty;
  questionIndex: number;
  questionCount: number;
  score: number;
  remainingMs: number;
  isQuestionAnswered: boolean;
}

export interface InvariantCheckResult {
  ok: boolean;
  violations: string[];
}

export interface GeoGlobalHook {
  invariants(): InvariantCheckResult;
  getState(): GeoRuntimeState;
  // Геометрия окна, оболочки, HUD, сцены и карты (D32), те же числа, что в оверлее ?debug=1
  layout(): GeoLayoutSnapshot;
  // Экранная точка текущей цели на карте игры — e2e тапает ровно в неё
  targetClientPoint(): Px | null;
}

let activeGameMap: MapRendererInstance | null = null;

// expected: снимаем регистрацию, только если на карте игры всё ещё этот экземпляр
export function setActiveGameMap(
  instance: MapRendererInstance | null,
  expected?: MapRendererInstance,
): void {
  if (instance === null && expected && activeGameMap !== expected) return;
  activeGameMap = instance;
}

function getTargetClientPoint(): Px | null {
  if (!activeGameMap || !currentState.targetPoint) return null;
  return activeGameMap.toClient(currentState.targetPoint);
}

declare global {
  interface Window {
    __geo?: GeoGlobalHook;
  }
}

let currentState: GeoRuntimeState = {
  screen: 'menu',
  locale: 'en',
  theme: 'dark',
  nickname: 'Player',
  mapStyle: {
    projection: 'naturalEarth1',
    palette: 'midnight',
  },
  roundId: null,
  configId: null,
  region: 'world',
  targetPoint: null,
  difficulty: 'normal',
  questionIndex: 0,
  questionCount: 0,
  score: 0,
  remainingMs: 0,
  isQuestionAnswered: false,
};

export function updateGeoRuntimeState(patch: Partial<GeoRuntimeState>): void {
  currentState = {
    ...currentState,
    ...patch,
  };
}

export function getGeoRuntimeState(): GeoRuntimeState {
  return { ...currentState };
}

export function checkGeoInvariants(): InvariantCheckResult {
  const violations: string[] = [];

  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return { ok: true, violations };
  }

  // 1. Инвариант «без государственных границ»: никаких слоёв стран, границ или админ-деления
  const forbiddenLayerSelectors = [
    '[data-layer*="countr"]',
    '[data-layer*="border"]',
    '[data-layer*="admin"]',
  ];
  for (const selector of forbiddenLayerSelectors) {
    const matched = document.querySelectorAll(selector);
    if (matched.length > 0) {
      violations.push(`Forbidden border/admin layer found matching selector: ${selector}`);
    }
  }

  // 2. Инвариант вписывания карты в экран телефона в landscape на экране игры
  const isGameScreenInDom = document.querySelector('[data-testid="screen-game"]') !== null;
  if (isGameScreenInDom || currentState.screen === 'game') {
    const svg = document.querySelector<SVGSVGElement>('[data-testid="world-map-svg"]');
    if (!svg) {
      violations.push('Game screen is active, but [data-testid="world-map-svg"] is missing');
    } else if (window.innerWidth >= window.innerHeight && window.innerWidth >= 500) {
      const rect = svg.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        if (rect.left < -2) {
          violations.push(`Map SVG overflows left viewport edge: left=${rect.left.toFixed(1)}`);
        }
        if (rect.top < -2) {
          violations.push(`Map SVG overflows top viewport edge: top=${rect.top.toFixed(1)}`);
        }
        if (rect.right > window.innerWidth + 2) {
          violations.push(
            `Map SVG overflows right viewport edge: right=${rect.right.toFixed(1)}, innerWidth=${window.innerWidth}`,
          );
        }
        if (rect.bottom > window.innerHeight + 2) {
          violations.push(
            `Map SVG overflows bottom viewport edge: bottom=${rect.bottom.toFixed(1)}, innerHeight=${window.innerHeight}`,
          );
        }
      }
    }
  }

  // 3. Отсутствие NaN или undefined в видимом тексте страницы
  const bodyText = document.body?.textContent ?? '';
  if (/\bNaN\b/.test(bodyText)) {
    violations.push('Visible text in document.body contains "NaN"');
  }
  if (/\bundefined\b/.test(bodyText)) {
    violations.push('Visible text in document.body contains "undefined"');
  }

  // 4. Счёт и таймер на экране игры — неотрицательные конечные числа
  if (isGameScreenInDom || currentState.screen === 'game') {
    if (!Number.isFinite(currentState.score) || currentState.score < 0) {
      violations.push(`Invalid game score in state: ${String(currentState.score)}`);
    }
    if (!Number.isFinite(currentState.remainingMs) || currentState.remainingMs < 0) {
      violations.push(`Invalid game timer remainingMs in state: ${String(currentState.remainingMs)}`);
    }

    const scoreEl = document.querySelector('[data-testid="game-score"]');
    const timerEl = document.querySelector('[data-testid="game-timer"]');

    // Текущая цель обязана лежать внутри рамки региона карты (D26)
    if (currentState.targetPoint && !isPointInRegion(currentState.targetPoint, currentState.region)) {
      violations.push(
        `Current target (${currentState.targetPoint.lat}, ${currentState.targetPoint.lon}) is outside map region "${currentState.region}"`,
      );
    }
    const svg = document.querySelector('[data-testid="world-map-svg"]');
    const renderedRegion = svg?.getAttribute('data-region');
    if (svg && renderedRegion && renderedRegion !== currentState.region) {
      violations.push(
        `Rendered map region "${renderedRegion}" differs from round region "${currentState.region}"`,
      );
    }
    if (scoreEl) {
      const rawScore = Number(scoreEl.getAttribute('data-value') ?? scoreEl.textContent?.replace(/[^\d.-]/g, ''));
      if (!Number.isFinite(rawScore) || rawScore < 0) {
        violations.push(`Invalid score rendered in DOM: "${scoreEl.textContent ?? ''}"`);
      }
    }
    if (timerEl) {
      const rawTimer = Number(timerEl.getAttribute('data-value') ?? timerEl.textContent?.replace(/[^\d.-]/g, ''));
      if (!Number.isFinite(rawTimer) || rawTimer < 0) {
        violations.push(`Invalid timer rendered in DOM: "${timerEl.textContent ?? ''}"`);
      }
    }
  }

  // 5. Геометрия (D32): оболочка = окно, карта заполняет сцену до низа, нет пустой полосы под HUD
  violations.push(...checkLayoutInvariants(collectLayoutSnapshot(), isGameScreenInDom));

  return {
    ok: violations.length === 0,
    violations,
  };
}

export function registerGeoGlobalHook(): GeoGlobalHook {
  const hook: GeoGlobalHook = {
    invariants: checkGeoInvariants,
    getState: getGeoRuntimeState,
    layout: () => collectLayoutSnapshot(),
    targetClientPoint: getTargetClientPoint,
  };

  if (typeof window !== 'undefined') {
    window.__geo = hook;
  }

  return hook;
}
