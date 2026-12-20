// Реальная видимая высота окна в CSS-переменной --app-height.
// Мобильные браузеры после поворота телефона и при скрытии адресной строки
// не всегда пересчитывают 100vh/100dvh — тогда экран игры оказывается выше видимой части,
// а карта сползает вниз. Поэтому высоту меряем сами на каждое изменение размеров.

const CSS_VAR = '--app-height';
// Браузер может прислать orientationchange до того, как поменяет размеры окна
const LATE_REMEASURE_MS = [100, 400];

export function measureViewportHeight(win: Window): number {
  const vv = win.visualViewport;
  // При увеличении щипком visualViewport меньше макета — тогда берём innerHeight
  if (vv && Math.abs(vv.scale - 1) < 0.01) {
    return Math.round(vv.height);
  }
  return Math.round(win.innerHeight);
}

export function installViewportHeight(win: Window = window): () => void {
  const root = win.document.documentElement;
  const timers: number[] = [];

  const apply = () => {
    const height = measureViewportHeight(win);
    if (height > 0) {
      root.style.setProperty(CSS_VAR, `${height}px`);
    }
    // Страница не должна оставаться прокрученной после поворота
    if (win.scrollY !== 0) win.scrollTo(0, 0);
  };

  const applyWithLateRetries = () => {
    apply();
    for (const delay of LATE_REMEASURE_MS) {
      timers.push(win.setTimeout(apply, delay));
    }
  };

  apply();
  win.addEventListener('resize', apply);
  win.addEventListener('orientationchange', applyWithLateRetries);
  win.visualViewport?.addEventListener('resize', apply);

  return () => {
    win.removeEventListener('resize', apply);
    win.removeEventListener('orientationchange', applyWithLateRetries);
    win.visualViewport?.removeEventListener('resize', apply);
    for (const t of timers) win.clearTimeout(t);
    root.style.removeProperty(CSS_VAR);
  };
}
