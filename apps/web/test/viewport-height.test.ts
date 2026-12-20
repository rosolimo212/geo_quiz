// @vitest-environment jsdom
// Баг с телефона: после поворота в landscape экран игры оставался высотой с портрет,
// карта сползала вниз под адресную строку. Высота экрана должна следовать за окном.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { installViewportHeight } from '../src/viewport-height.js';

function setInnerHeight(height: number): void {
  Object.defineProperty(window, 'innerHeight', { writable: true, configurable: true, value: height });
}

function appHeightVar(): string {
  return document.documentElement.style.getPropertyValue('--app-height');
}

describe('installViewportHeight — реальная видимая высота в --app-height', () => {
  let uninstall: (() => void) | null = null;

  afterEach(() => {
    uninstall?.();
    uninstall = null;
    vi.useRealTimers();
  });

  it('сразу выставляет текущую высоту и обновляет её при resize', () => {
    setInnerHeight(800);
    uninstall = installViewportHeight(window);
    expect(appHeightVar()).toBe('800px');

    setInnerHeight(340);
    window.dispatchEvent(new Event('resize'));
    expect(appHeightVar()).toBe('340px');
  });

  it('после поворота перемеряет высоту ещё раз, если браузер поменял размер окна с опозданием', () => {
    vi.useFakeTimers();
    setInnerHeight(800);
    uninstall = installViewportHeight(window);

    // orientationchange приходит, а размеры окна ещё портретные
    window.dispatchEvent(new Event('orientationchange'));
    expect(appHeightVar()).toBe('800px');

    // браузер обновил размеры без события resize
    setInnerHeight(340);
    vi.advanceTimersByTime(500);
    expect(appHeightVar()).toBe('340px');
  });

  it('снимает переменную и обработчики при отключении', () => {
    setInnerHeight(390);
    uninstall = installViewportHeight(window);
    uninstall();
    uninstall = null;
    expect(appHeightVar()).toBe('');

    setInnerHeight(500);
    window.dispatchEvent(new Event('resize'));
    expect(appHeightVar()).toBe('');
  });
});
