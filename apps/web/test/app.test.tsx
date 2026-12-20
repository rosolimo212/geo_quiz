// @vitest-environment jsdom
// Интеграционные тесты экранов веб-приложения и инвариантов window.__geo (Этап 5).

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.js';
import { localGameClient } from '../src/services/local-game-client.js';
import { loadSettings } from '../src/services/settings-store.js';

function setViewportSize(width: number, height: number): void {
  act(() => {
    Object.defineProperty(window, 'innerWidth', {
      writable: true,
      configurable: true,
      value: width,
    });
    Object.defineProperty(window, 'innerHeight', {
      writable: true,
      configurable: true,
      value: height,
    });
    window.dispatchEvent(new Event('resize'));
  });
}

describe('Geo Quiz Web App — экраны, настройки, раунд и инварианты', () => {
  beforeEach(() => {
    localStorage.clear();
    localGameClient.clearAll();
    setViewportSize(844, 390);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('рендерит главное меню, переключает язык RU/EN и тему Dark/Light, проверяет инварианты', () => {
    render(<App />);

    expect(screen.getByTestId('screen-menu')).toBeTruthy();
    expect(screen.getByTestId('btn-quick-play').textContent).toBe('Быстрая игра');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    // Проверка глобального хука инвариантов на старте
    expect(window.__geo).toBeDefined();
    expect(window.__geo!.invariants()).toEqual({ ok: true, violations: [] });

    // Переключаем язык RU → EN
    fireEvent.click(screen.getByTestId('lang-toggle'));
    expect(screen.getByTestId('btn-quick-play').textContent).toBe('Quick Play');
    expect(loadSettings().locale).toBe('en');

    // Переключаем тему dark → light
    fireEvent.click(screen.getByTestId('theme-toggle'));
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(loadSettings().theme).toBe('light');

    expect(window.__geo!.invariants()).toEqual({ ok: true, violations: [] });
  });

  it('показывает баннер rotate-hint в портретной ориентации (390×844) и скрывает в landscape (844×390)', () => {
    setViewportSize(390, 844);
    render(<App />);

    expect(screen.getByTestId('rotate-hint')).toBeTruthy();

    setViewportSize(844, 390);
    expect(screen.queryByTestId('rotate-hint')).toBeNull();
  });

  it('открывает настройки, меняет палитру, проекцию и никнейм, сохраняя их в localStorage', () => {
    render(<App />);

    fireEvent.click(screen.getByTestId('btn-settings'));
    expect(screen.getByTestId('screen-settings')).toBeTruthy();

    // Превью карты отрендерилось
    expect(screen.getByTestId('world-map-svg')).toBeTruthy();

    // Смена никнейма
    const nickInput = screen.getByTestId('settings-nickname-input') as HTMLInputElement;
    fireEvent.change(nickInput, { target: { value: 'AtlasHero' } });
    expect(loadSettings().nickname).toBe('AtlasHero');

    // Смена палитры и проекции
    fireEvent.click(screen.getByTestId('settings-palette-emerald'));
    fireEvent.click(screen.getByTestId('settings-projection-robinson'));

    const saved = loadSettings();
    expect(saved.mapStyle).toEqual({
      palette: 'emerald',
      projection: 'robinson',
    });

    // Смена языка и темы внутри экрана настроек
    fireEvent.click(screen.getByTestId('settings-lang-en'));
    fireEvent.click(screen.getByTestId('settings-theme-light'));
    expect(loadSettings().locale).toBe('en');
    expect(loadSettings().theme).toBe('light');

    expect(window.__geo!.invariants()).toEqual({ ok: true, violations: [] });

    // Возврат в меню
    fireEvent.click(screen.getByTestId('btn-back-menu'));
    expect(screen.getByTestId('screen-menu')).toBeTruthy();
  });

  it('проходит полный цикл раунда из 12 вопросов: быстрая игра → ответы → экран результатов → таблица лидеров', async () => {
    render(<App />);

    // Запускаем быструю игру
    fireEvent.click(screen.getByTestId('btn-quick-play'));

    await waitFor(() => {
      expect(screen.getByTestId('screen-game')).toBeTruthy();
    });

    expect(screen.getByTestId('game-progress').textContent).toContain('1');
    expect(screen.getByTestId('game-Progress'.toLowerCase()).textContent).toContain('12');
    expect(screen.getByTestId('game-prompt').textContent?.length).toBeGreaterThan(1);
    expect(screen.getByTestId('world-map-svg')).toBeTruthy();

    // Проверяем инварианты на экране игры
    expect(window.__geo!.invariants()).toEqual({ ok: true, violations: [] });

    // Проходим все 12 вопросов подряд
    for (let i = 0; i < 12; i++) {
      const svg = screen.getByTestId('world-map-svg');
      vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
        left: 0,
        top: 44,
        width: 800,
        height: 346,
        right: 800,
        bottom: 390,
        x: 0,
        y: 44,
        toJSON: () => ({}),
      });

      // Клик по центру карты
      fireEvent.click(svg, { clientX: 400, clientY: 200 });

      // Появляется плашка обратной связи и кнопка перехода
      const feedback = await waitFor(() => screen.getByTestId('question-feedback'));
      expect(feedback).toBeTruthy();

      // Повторный клик по карте во время показа обратной связи не должен ломать состояние
      fireEvent.click(svg, { clientX: 250, clientY: 150 });
      expect(window.__geo!.invariants()).toEqual({ ok: true, violations: [] });

      const nextBtn = screen.getByTestId('next-question-btn');
      fireEvent.click(nextBtn);
    }

    // После 12-го вопроса должен открыться экран итогов
    await waitFor(() => {
      expect(screen.getByTestId('screen-result')).toBeTruthy();
    });

    expect(screen.getByTestId('result-total-score').textContent).toBeTruthy();
    expect(screen.getByTestId('result-avg-distance').textContent).toBeTruthy();
    expect(screen.getByTestId('result-breakdown').children).toHaveLength(12);

    // Проверяем кнопку шаринга
    fireEvent.click(screen.getByTestId('btn-share'));
    await waitFor(() => {
      expect(screen.getByTestId('share-copied-toast')).toBeTruthy();
    });

    expect(window.__geo!.invariants()).toEqual({ ok: true, violations: [] });

    // Переходим в меню и открываем таблицу лидеров
    fireEvent.click(screen.getByTestId('btn-back-menu'));
    expect(screen.getByTestId('screen-menu')).toBeTruthy();

    fireEvent.click(screen.getByTestId('btn-leaderboard'));
    await waitFor(() => {
      expect(screen.getByTestId('screen-leaderboard')).toBeTruthy();
      expect(screen.getByTestId('leaderboard-table')).toBeTruthy();
    });

    expect(window.__geo!.invariants()).toEqual({ ok: true, violations: [] });
  });

  it('позволяет выбрать сложность на экране ChooseTheme и открыть PvP-заглушку', async () => {
    render(<App />);

    // Проверим PvP-заглушку
    fireEvent.click(screen.getByTestId('btn-pvp'));
    expect(screen.getByTestId('screen-pvp')).toBeTruthy();
    fireEvent.click(screen.getByTestId('btn-back-menu'));
    expect(screen.getByTestId('screen-menu')).toBeTruthy();

    // Проверим экран выбора режима
    fireEvent.click(screen.getByTestId('btn-choose-theme'));
    expect(screen.getByTestId('screen-choose-theme')).toBeTruthy();
    expect(screen.getByTestId('round-card-capitals')).toBeTruthy();

    fireEvent.click(screen.getByTestId('difficulty-hard'));
    fireEvent.click(screen.getByTestId('btn-start-round'));

    await waitFor(() => {
      expect(screen.getByTestId('screen-game')).toBeTruthy();
    });
    expect(window.__geo!.getState().difficulty).toBe('hard');
    expect(window.__geo!.invariants()).toEqual({ ok: true, violations: [] });
  });
});
