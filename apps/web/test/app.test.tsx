// @vitest-environment jsdom
// Интеграционные тесты экранов веб-приложения и инвариантов window.__geo (Этап 5).

import { getDictionary, getRoundConfig } from '@geo/content';
import { localize, scoreRound, type RoundPlan } from '@geo/shared';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.js';
import { GameScreen } from '../src/screens/GameScreen.js';
import { ResultScreen } from '../src/screens/ResultScreen.js';
import { localGameClient } from '../src/services/local-game-client.js';
import { loadSettings } from '../src/services/settings-store.js';

function mockSvgRect(svg: Element): void {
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
}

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

describe('GeoDarts Web App — экраны, настройки, раунд и инварианты', () => {
  beforeEach(() => {
    localStorage.clear();
    localGameClient.clearAll();
    setViewportSize(844, 390);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('рендерит главное меню на английском (D28), переключает язык EN/RU и тему Dark/Light, проверяет инварианты', () => {
    render(<App />);

    expect(screen.getByTestId('screen-menu')).toBeTruthy();
    expect(screen.getByText('GeoDarts')).toBeTruthy();
    expect(screen.getByTestId('btn-quick-play').textContent).toBe('Quick Play');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(screen.getByTestId('menu-greeting').textContent).toContain(loadSettings().nickname);
    expect(screen.getByTestId('menu-change-name')).toBeTruthy();

    // Проверка глобального хука инвариантов на старте
    expect(window.__geo).toBeDefined();
    expect(window.__geo!.invariants()).toEqual({ ok: true, violations: [] });

    // Переключаем язык EN → RU
    fireEvent.click(screen.getByTestId('lang-toggle'));
    expect(screen.getByTestId('btn-quick-play').textContent).toBe('Быстрая игра');
    expect(screen.getByTestId('menu-greeting').textContent).toMatch(/^Привет,/);
    expect(loadSettings().locale).toBe('ru');
    expect(document.documentElement.lang).toBe('ru');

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
    fireEvent.click(screen.getByTestId('settings-lang-ru'));
    fireEvent.click(screen.getByTestId('settings-theme-light'));
    expect(loadSettings().locale).toBe('ru');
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
    expect(screen.getByTestId('game-task').textContent?.length).toBeGreaterThan(3);
    await waitFor(() => {
      expect(screen.getByTestId('world-map-svg')).toBeTruthy();
    });

    // Быстрая игра выбрала одну из играбельных тем; карта нарисована в регионе этой темы
    const configId = window.__geo!.getState().configId!;
    const config = getRoundConfig(configId);
    expect(localGameClient.canCreateRound(configId, 'normal')).toBe(true);
    expect(screen.getByTestId('world-map-svg').getAttribute('data-region')).toBe(
      config.region ?? 'world',
    );

    // Проверяем инварианты на экране игры
    expect(window.__geo!.invariants()).toEqual({ ok: true, violations: [] });

    // Проходим все 12 вопросов подряд
    for (let i = 0; i < 12; i++) {
      const svg = screen.getByTestId('world-map-svg');
      mockSvgRect(svg);

      // Клик по центру карты
      fireEvent.click(svg, { clientX: 400, clientY: 200 });

      // Появляется центральное окошко обратной связи с оценкой, расстоянием и очками
      const feedback = await waitFor(() => screen.getByTestId('question-feedback'));
      expect(feedback).toBeTruthy();
      expect(screen.getByTestId('feedback-grade').textContent?.length).toBeGreaterThan(2);
      expect(screen.getByTestId('feedback-answer').textContent).toContain('Answer');
      expect(screen.getByTestId('feedback-distance').textContent).toContain('km');
      expect(screen.getByTestId('feedback-points').textContent).toContain('pts');
      expect(screen.getByTestId('feedback-facts').textContent?.length).toBeGreaterThan(3);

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
    expect(screen.getByTestId('result-score-percent').textContent).toContain('%');
    expect(screen.getByTestId('result-round-grade').textContent?.length).toBeGreaterThan(3);
    expect(screen.getByTestId('result-theme-badge').textContent).toContain(
      localize(config.title, 'en'),
    );
    expect(screen.getByTestId('result-difficulty-badge').textContent).toContain('Normal');
    expect(screen.getByTestId('result-avg-distance').textContent).toBeTruthy();
    expect(screen.getByTestId('result-summary-map')).toBeTruthy();
    expect(screen.getByTestId('result-breakdown').querySelectorAll('tbody tr')).toHaveLength(12);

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

    // В таблице лидеров есть процент от максимума, тема, сложность и фильтр по теме (D22)
    expect(screen.getByTestId('lb-row-percent-0').textContent).toContain('%');
    expect(screen.getByTestId(`lb-theme-${configId}`)).toBeTruthy();
    fireEvent.click(screen.getByTestId(`lb-theme-${configId}`));
    await waitFor(() => {
      expect(screen.getByTestId('leaderboard-table')).toBeTruthy();
    });

    expect(window.__geo!.invariants()).toEqual({ ok: true, violations: [] });

    // Строка текущего игрока в таблице лидеров выделена (D46)
    const selfRows = screen.getByTestId('leaderboard-table').querySelectorAll('tr.is-self');
    expect(selfRows.length).toBeGreaterThan(0);
  });

  it('меняет имя с главной страницы и показывает новое приветствие (D47)', () => {
    render(<App />);
    fireEvent.click(screen.getByTestId('lang-toggle'));
    fireEvent.click(screen.getByTestId('menu-change-name'));
    const input = screen.getByTestId('menu-nickname-input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Капибара' } });
    fireEvent.click(screen.getByTestId('menu-nickname-save'));
    expect(loadSettings().nickname).toBe('Капибара');
    expect(screen.getByTestId('menu-greeting').textContent).toBe('Привет, Капибара');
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
    expect(screen.getByTestId('theme-grid')).toBeTruthy();
    expect(screen.getByTestId('round-card-capitals')).toBeTruthy();
    expect(screen.getByTestId('round-card-capitals').getAttribute('data-available')).toBe('true');
    expect(screen.getByTestId('round-region-capitals').textContent).toBe('World');
    fireEvent.click(screen.getByTestId('round-card-capitals'));

    fireEvent.click(screen.getByTestId('difficulty-hard'));
    fireEvent.click(screen.getByTestId('btn-start-round'));

    await waitFor(() => {
      expect(screen.getByTestId('screen-game')).toBeTruthy();
    });
    expect(window.__geo!.getState().difficulty).toBe('hard');
    expect(window.__geo!.invariants()).toEqual({ ok: true, violations: [] });
  });

  it('при русском языке браузера и без сохранённых настроек интерфейс открывается на русском (D28)', () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('ru-RU');
    render(<App />);
    expect(screen.getByTestId('btn-quick-play').textContent).toBe('Быстрая игра');
    expect(document.documentElement.lang).toBe('ru');
  });
});

describe('Региональный раунд (D26) и универсальный интерфейс вопроса', () => {
  const plan: RoundPlan = {
    roundId: 'round-test-europe',
    seed: 'seed',
    configId: 'billionaire-birthplaces',
    title: { en: 'Birthplaces', ru: 'Места рождения' },
    task: { en: 'Where was this person born?', ru: 'Где родился этот человек?' },
    region: 'europe',
    difficulty: 'normal',
    scoring: { maxPoints: 1000, perfectRadiusKm: 25, zeroRadiusKm: 1500, k: 100, minTimeFactor: 0.5 },
    questions: [
      {
        index: 0,
        targetId: 'q1',
        prompt: { en: 'Karl Example' },
        hint: { en: 'Retail', ru: 'Ритейл' },
        place: { en: 'Hamburg', ru: 'Гамбург' },
        point: { lat: 53.55, lon: 9.99 },
        timeLimitMs: 7000,
      },
      {
        index: 1,
        targetId: 'q2',
        prompt: { en: 'Lisbon', ru: 'Лиссабон' },
        point: { lat: 38.72, lon: -9.14 },
        timeLimitMs: 7000,
      },
    ],
  };

  beforeEach(() => {
    localStorage.clear();
    setViewportSize(844, 390);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('GameScreen: задание темы над вопросом, карта региона, подпись ответа = place ?? prompt', async () => {
    const onFinish = vi.fn();
    const settings = { ...loadSettings(), locale: 'ru' as const };
    render(
      <GameScreen
        dict={getDictionary('ru')}
        settings={settings}
        plan={plan}
        onFinishRound={onFinish}
        onQuitToMenu={() => {}}
      />,
    );

    expect(screen.getByTestId('game-task').textContent).toBe('Где родился этот человек?');
    expect(screen.getByTestId('game-prompt').textContent).toBe('Karl Example');
    expect(screen.getByTestId('game-hint').textContent).toBe('Ритейл');
    const svg = screen.getByTestId('world-map-svg');
    expect(svg.getAttribute('data-region')).toBe('europe');
    expect(window.__geo!.getState().region).toBe('europe');
    expect(window.__geo!.invariants()).toEqual({ ok: true, violations: [] });

    mockSvgRect(svg);
    fireEvent.click(svg, { clientX: 400, clientY: 200 });
    await waitFor(() => screen.getByTestId('question-feedback'));
    expect(screen.getByTestId('feedback-answer').textContent).toContain('Гамбург');

    const feedback = screen.getByTestId('question-feedback');
    const stage = screen.getByTestId('game-map-stage');
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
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
    vi.spyOn(feedback, 'getBoundingClientRect').mockReturnValue({
      left: 412,
      top: 80,
      width: 380,
      height: 240,
      right: 792,
      bottom: 320,
      x: 412,
      y: 80,
      toJSON: () => ({}),
    });
    act(() => {
      feedback.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 500, clientY: 120 }));
      window.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 220, clientY: 160 }));
      window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 220, clientY: 160 }));
    });
    expect(feedback.getAttribute('data-dragged')).toBe('true');
    expect(feedback.style.left).toBe('132px');
    expect(feedback.style.top).toBe('76px');

    fireEvent.click(screen.getByTestId('next-question-btn'));
    // Второй вопрос без place и hint: ответ — сам вопрос, подсказки нет
    expect(screen.getByTestId('game-prompt').textContent).toBe('Лиссабон');
    expect(screen.queryByTestId('game-hint')).toBeNull();
    fireEvent.click(screen.getByTestId('world-map-svg'), { clientX: 300, clientY: 250 });
    await waitFor(() => screen.getByTestId('question-feedback'));
    expect(screen.getByTestId('feedback-answer').textContent).toContain('Лиссабон');
    expect(window.__geo!.invariants()).toEqual({ ok: true, violations: [] });
  });

  it('историческая битва: в вопросе год, в карточке дата, стороны, полководцы и победитель', async () => {
    const battlePlan: RoundPlan = {
      roundId: 'round-test-battle',
      seed: 'seed',
      configId: 'historical-battles',
      title: { en: 'Historical Battles', ru: 'Исторические битвы' },
      task: { en: 'Find the battle', ru: 'Найдите битву' },
      region: 'world',
      difficulty: 'normal',
      scoring: { maxPoints: 1000, perfectRadiusKm: 150, zeroRadiusKm: 5000, k: 300, minTimeFactor: 0.5 },
      questions: [
        {
          index: 0,
          targetId: 'battle-q570204',
          prompt: { en: 'Battle of the Kalka River', ru: 'Битва на реке Калке' },
          hint: { en: '1223', ru: '1223' },
          point: { lat: 47.25, lon: 37.5 },
          timeLimitMs: 7000,
          facts: [
            { type: 'battleDate', year: 1223, month: 5, day: 31 },
            {
              type: 'belligerents',
              value: [
                { en: 'Mongol Empire', ru: 'Монгольская империя' },
                { en: "Rus' principalities and Cumans", ru: 'Русские княжества и половцы' },
              ],
            },
            {
              type: 'commanders',
              value: [
                { en: 'Jebe', ru: 'Джэбэ' },
                { en: 'Subutai', ru: 'Субэдэй' },
              ],
            },
            { type: 'victor', value: [{ en: 'Mongol Empire', ru: 'Монгольская империя' }] },
          ],
        },
      ],
    };
    render(
      <GameScreen
        dict={getDictionary('ru')}
        settings={{ ...loadSettings(), locale: 'ru' }}
        plan={battlePlan}
        onFinishRound={() => {}}
        onQuitToMenu={() => {}}
      />,
    );
    expect(screen.getByTestId('game-task').textContent).toBe('Найдите битву');
    expect(screen.getByTestId('game-prompt').textContent).toBe('Битва на реке Калке');
    expect(screen.getByTestId('game-hint').textContent).toBe('1223');
    const svg = screen.getByTestId('world-map-svg');
    mockSvgRect(svg);
    fireEvent.click(svg, { clientX: 400, clientY: 200 });
    await waitFor(() => screen.getByTestId('question-feedback'));
    const facts = screen.getByTestId('feedback-facts').textContent ?? '';
    expect(facts).toMatch(/1223/);
    expect(facts).toContain('Монгольская империя');
    expect(facts).toContain('Субэдэй');
    expect(facts).toContain('Победитель');
  });

  it('инвариант: цель вне рамки региона карты — нарушение', () => {
    const outside: RoundPlan = {
      ...plan,
      questions: [{ ...plan.questions[0]!, point: { lat: 35.68, lon: 139.65 } }],
    };
    render(
      <GameScreen
        dict={getDictionary('en')}
        settings={loadSettings()}
        plan={outside}
        onFinishRound={() => {}}
        onQuitToMenu={() => {}}
      />,
    );
    const inv = window.__geo!.invariants();
    expect(inv.ok).toBe(false);
    expect(inv.violations.join(' ')).toMatch(/outside map region "europe"/);
  });

  it('ResultScreen: обзорная карта в регионе раунда и колонка правильного ответа', async () => {
    const result = scoreRound(plan, [
      { questionIndex: 0, tap: { lat: 52.52, lon: 13.4 }, elapsedMs: 2000 },
      { questionIndex: 1, tap: null, elapsedMs: 7000 },
    ]);
    render(
      <ResultScreen
        dict={getDictionary('en')}
        locale="en"
        playerId="p"
        mapStyle={{ projection: 'naturalEarth1', palette: 'midnight' }}
        plan={plan}
        result={result}
        onPlayAgain={() => {}}
        onOtherMode={() => {}}
        onBackToMenu={() => {}}
      />,
    );
    const svg = await waitFor(() => {
      const node = screen.getByTestId('result-summary-map').querySelector('svg');
      expect(node).toBeTruthy();
      return node!;
    });
    expect(svg.getAttribute('data-region')).toBe('europe');
    expect(screen.getByTestId('result-answer-0').textContent).toBe('Hamburg');
    expect(screen.getByTestId('result-answer-1').textContent).toBe('Lisbon');
    expect(screen.getByTestId('result-row-0').textContent).toContain('Karl Example');
  });
});
