// Снимок геометрии экрана (D32): размеры окна, оболочки, HUD, сцены карты, SVG и суши.
// Используется оверлеем диагностики (?debug=1), хуком window.__geo.layout() и инвариантами вёрстки.

export const SHELL_SELECTOR = '[data-testid="app-shell"]';
export const HUD_SELECTOR = '[data-testid="game-hud"]';
export const STAGE_SELECTOR = '[data-testid="game-map-stage"]';
const MAP_SVG_SELECTOR = '[data-testid="world-map-svg"]';

// Допуск сравнения прямоугольников: округление субпикселей и рамки
const RECT_TOLERANCE_PX = 2;
// Суша должна занимать не меньше этой доли ширины или высоты сцены
const MIN_LAND_FILL = 0.85;
// Пустая полоса между HUD и картой: не больше max(12 px, 10% высоты сцены)
const MAX_GAP_MIN_PX = 12;
const MAX_GAP_SHARE = 0.1;

export interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

export interface GeoLayoutSnapshot {
  innerWidth: number;
  innerHeight: number;
  docClientWidth: number;
  docClientHeight: number;
  visualViewport: { width: number; height: number; scale: number; offsetTop: number } | null;
  orientation: string;
  dpr: number;
  screenWidth: number;
  screenHeight: number;
  userAgent: string;
  shell: RectBox | null;
  hud: RectBox | null;
  stage: RectBox | null;
  svg: RectBox | null;
  sphere: RectBox | null;
  land: RectBox | null;
}

function toBox(el: Element | null | undefined): RectBox | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return {
    top: r.top,
    left: r.left,
    width: r.width,
    height: r.height,
    right: r.right,
    bottom: r.bottom,
  };
}

// Пока элемент не размечен (jsdom, display:none), его прямоугольник нулевой — проверять нечего
function isMeasured(box: RectBox | null): box is RectBox {
  return box !== null && box.width > 0 && box.height > 0;
}

function readOrientation(win: Window): string {
  const type = win.screen?.orientation?.type;
  if (type) return type;
  if (typeof win.matchMedia === 'function') {
    return win.matchMedia('(orientation: portrait)').matches ? 'portrait (media)' : 'landscape (media)';
  }
  return 'n/a';
}

export function collectLayoutSnapshot(
  doc: Document = document,
  win: Window = window,
): GeoLayoutSnapshot {
  const stageEl = doc.querySelector(STAGE_SELECTOR);
  const svgEl = stageEl?.querySelector(MAP_SVG_SELECTOR) ?? doc.querySelector(MAP_SVG_SELECTOR);
  const vv = win.visualViewport;
  return {
    innerWidth: win.innerWidth,
    innerHeight: win.innerHeight,
    docClientWidth: doc.documentElement.clientWidth,
    docClientHeight: doc.documentElement.clientHeight,
    visualViewport: vv
      ? { width: vv.width, height: vv.height, scale: vv.scale, offsetTop: vv.offsetTop }
      : null,
    orientation: readOrientation(win),
    dpr: win.devicePixelRatio || 1,
    screenWidth: win.screen?.width ?? 0,
    screenHeight: win.screen?.height ?? 0,
    userAgent: win.navigator?.userAgent ?? '',
    shell: toBox(doc.querySelector(SHELL_SELECTOR)),
    hud: toBox(doc.querySelector(HUD_SELECTOR)),
    stage: toBox(stageEl),
    svg: toBox(svgEl),
    sphere: toBox(svgEl?.querySelector('[data-layer="sphere"]')),
    land: toBox(svgEl?.querySelector('[data-layer="land"]')),
  };
}

function px(value: number): string {
  return Number.isFinite(value) ? value.toFixed(1) : 'n/a';
}

function differs(a: number, b: number): boolean {
  return Math.abs(a - b) > RECT_TOLERANCE_PX;
}

// Инварианты геометрии (D32). isGameScreen — проверки сцены карты экрана игры.
export function checkLayoutInvariants(s: GeoLayoutSnapshot, isGameScreen: boolean): string[] {
  const violations: string[] = [];
  const { shell } = s;
  if (!isMeasured(shell)) return violations;

  if (
    differs(shell.left, 0) ||
    differs(shell.top, 0) ||
    differs(shell.width, s.innerWidth) ||
    differs(shell.height, s.innerHeight)
  ) {
    violations.push(
      `App shell ${px(shell.left)},${px(shell.top)} ${px(shell.width)}x${px(shell.height)} != window ${s.innerWidth}x${s.innerHeight}`,
    );
  }

  if (!isGameScreen) return violations;

  const { stage, svg, hud, land, sphere } = s;
  if (!isMeasured(stage)) {
    violations.push('Game screen is active, but the map stage is missing or has zero size');
    return violations;
  }
  if (differs(stage.bottom, shell.bottom)) {
    violations.push(
      `Map stage bottom ${px(stage.bottom)} != app shell bottom ${px(shell.bottom)}`,
    );
  }
  if (isMeasured(svg)) {
    if (
      differs(svg.left, stage.left) ||
      differs(svg.top, stage.top) ||
      differs(svg.width, stage.width) ||
      differs(svg.height, stage.height)
    ) {
      violations.push(
        `Map SVG ${px(svg.width)}x${px(svg.height)} at ${px(svg.left)},${px(svg.top)} != stage ${px(stage.width)}x${px(stage.height)} at ${px(stage.left)},${px(stage.top)}`,
      );
    }
  }
  if (isMeasured(land)) {
    const fill = Math.max(land.width / stage.width, land.height / stage.height);
    if (fill < MIN_LAND_FILL) {
      violations.push(
        `Land fills only ${(fill * 100).toFixed(0)}% of the map stage (min ${MIN_LAND_FILL * 100}%)`,
      );
    }
  }
  if (isMeasured(hud)) {
    const tops = [sphere, land].filter(isMeasured).map((b) => b.top);
    if (tops.length > 0) {
      const gap = Math.min(...tops) - hud.bottom;
      const maxGap = Math.max(MAX_GAP_MIN_PX, stage.height * MAX_GAP_SHARE);
      if (gap > maxGap) {
        violations.push(
          `Empty band of ${px(gap)}px between HUD and map (max ${px(maxGap)}px)`,
        );
      }
    }
  }
  return violations;
}

function rectLine(name: string, box: RectBox | null): string {
  if (!box) return `${name}: -`;
  return `${name}: top ${px(box.top)} h ${px(box.height)} w ${px(box.width)}`;
}

// Строки для оверлея диагностики (текст для разработчика, не локализуется)
export function formatLayoutSnapshot(s: GeoLayoutSnapshot): string[] {
  const vv = s.visualViewport;
  return [
    `window ${s.innerWidth}x${s.innerHeight} dpr ${px(s.dpr)}`,
    vv
      ? `visualViewport ${px(vv.width)}x${px(vv.height)} scale ${vv.scale.toFixed(2)} top ${px(vv.offsetTop)}`
      : 'visualViewport: -',
    `orientation ${s.orientation}`,
    `docElement ${s.docClientWidth}x${s.docClientHeight} screen ${s.screenWidth}x${s.screenHeight}`,
    rectLine('shell', s.shell),
    rectLine('hud', s.hud),
    rectLine('stage', s.stage),
    rectLine('svg', s.svg),
    rectLine('land', s.land),
    `ua ${s.userAgent.slice(0, 90)}`,
  ];
}
