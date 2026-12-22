// @vitest-environment jsdom
// Тесты клиентского хранилища настроек и LocalGameClient (D10, D12, D14, D17).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { capitals, roundConfigs } from '@geo/content';
import type { Answer, RoundConfig, Target } from '@geo/shared';
import {
  ACTIVE_ROUNDS_STORAGE_KEY,
  EVENTS_STORAGE_KEY,
  LEADERBOARD_STORAGE_KEY,
  loadSettings,
  PLAYER_COOKIE_NAME,
  resetAllLocalData,
  detectDefaultLocale,
  saveSettings,
  SETTINGS_STORAGE_KEY,
} from '../src/services/settings-store.js';

function clearPlayerCookie(): void {
  document.cookie = `${PLAYER_COOKIE_NAME}=; Max-Age=0; Path=/`;
}

function readPlayerCookie(): string {
  const prefix = `${PLAYER_COOKIE_NAME}=`;
  const found = document.cookie.split('; ').find((part) => part.startsWith(prefix));
  return found ? decodeURIComponent(found.slice(prefix.length)) : '';
}
import { LocalGameClient, defaultTargetsFor } from '../src/services/local-game-client.js';
import { pickQuickPlayConfig } from '../src/App.js';

describe('settings-store & LocalGameClient', () => {
  beforeEach(() => {
    localStorage.clear();
    clearPlayerCookie();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('settings-store', () => {
    it('возвращает дефолтные настройки (locale=en, theme=dark, midnight/naturalEarth1) и сохраняет playerId', () => {
      const s1 = loadSettings();
      expect(s1.locale).toBe('en');
      expect(s1.theme).toBe('dark');
      expect(s1.nickname).not.toBe('Player');
      expect(s1.nickname.length).toBeGreaterThan(1);
      expect(s1.playerId.length).toBeGreaterThan(5);
      expect(s1.mapStyle).toEqual({
        projection: 'naturalEarth1',
        palette: 'midnight',
      });

      // Повторный вызов возвращает тот же playerId из localStorage
      const s2 = loadSettings();
      expect(s2.playerId).toBe(s1.playerId);
    });

    it('обновляет настройки через saveSettings и сохраняет их в localStorage', () => {
      const initial = loadSettings();
      const updated = saveSettings({
        locale: 'en',
        theme: 'light',
        nickname: 'GeoMaster',
        mapStyle: { projection: 'robinson', palette: 'emerald' },
      });

      expect(updated.locale).toBe('en');
      expect(updated.theme).toBe('light');
      expect(updated.nickname).toBe('GeoMaster');
      expect(updated.playerId).toBe(initial.playerId);
      expect(updated.mapStyle).toEqual({
        projection: 'robinson',
        palette: 'emerald',
      });

      const reloaded = loadSettings();
      expect(reloaded).toEqual(updated);
    });

    it('язык по умолчанию (D28): en, но ru для русскоязычного браузера; сохранённый выбор важнее', () => {
      const langSpy = vi.spyOn(navigator, 'language', 'get');

      langSpy.mockReturnValue('ru-RU');
      expect(detectDefaultLocale()).toBe('ru');
      expect(loadSettings().locale).toBe('ru');

      // Игрок явно выбрал английский — русский браузер больше не влияет
      saveSettings({ locale: 'en' });
      expect(loadSettings().locale).toBe('en');

      localStorage.clear();
      langSpy.mockReturnValue('de-DE');
      expect(detectDefaultLocale()).toBe('en');
      expect(loadSettings().locale).toBe('en');

      // Сохранённый русский остаётся русским в англоязычном браузере
      saveSettings({ locale: 'ru' });
      langSpy.mockReturnValue('en-US');
      expect(loadSettings().locale).toBe('ru');
    });
  });

  describe('LocalGameClient — полный цикл и перезагрузка', () => {
    it('проходит цикл createRound → submitAnswers → leaderboard с правильной сортировкой', async () => {
      const client = new LocalGameClient();

      // Раунд 1: точные ответы
      const plan1 = await client.createRound('capitals', 'seed-alpha');
      expect(plan1.questions).toHaveLength(12);
      expect(plan1.difficulty).toBe('normal');

      const perfectAnswers: Answer[] = plan1.questions.map((q) => ({
        questionIndex: q.index,
        tap: { ...q.point },
        elapsedMs: 1000,
      }));
      const res1 = await client.submitAnswers(plan1.roundId, perfectAnswers, 'Alice');
      expect(res1.total).toBeGreaterThan(10000);

      // Раунд 2: все промахи (таймауты)
      const plan2 = await client.createRound('capitals', 'seed-beta');
      const missedAnswers: Answer[] = plan2.questions.map((q) => ({
        questionIndex: q.index,
        tap: null,
        elapsedMs: 7000,
      }));
      const res2 = await client.submitAnswers(plan2.roundId, missedAnswers, 'Bob');
      expect(res2.total).toBe(0);

      const board = await client.leaderboard();
      expect(board.some((e) => e.nickname === 'Alice')).toBe(true);
      expect(board.some((e) => e.nickname === 'Bob')).toBe(true);
      expect(board[0]!.nickname).toBe('Alice');
      expect(board[0]!.total).toBe(res1.total);
      expect(board[0]!.avgDistanceKm).toBe(0);
      expect(board[0]!.isLocal).toBe(true);

      const bob = board.find((e) => e.nickname === 'Bob')!;
      expect(bob.total).toBe(0);
      expect(bob.avgDistanceKm).toBe(5000);
    });

    it('переживает перезагрузку страницы (новый экземпляр LocalGameClient читает данные из localStorage)', async () => {
      const client1 = new LocalGameClient();
      const plan = await client1.createRound('capitals', 'persist-seed');

      // Имитируем перезагрузку до отправки ответов: создаём новый клиент
      const client2 = new LocalGameClient();
      const answers: Answer[] = plan.questions.map((q) => ({
        questionIndex: q.index,
        tap: { ...q.point },
        elapsedMs: 500,
      }));
      const result = await client2.submitAnswers(plan.roundId, answers, 'Survivor');
      expect(result.total).toBeGreaterThan(0);

      // Третий экземпляр читает лидерборд и телеметрию
      const client3 = new LocalGameClient();
      const board = await client3.leaderboard();
      const survivor = board.find((e) => e.nickname === 'Survivor');
      expect(survivor?.roundId).toBe(plan.roundId);

      const events = client3.getEvents();
      expect(events.map((e) => e.type)).toEqual(['round_started', 'round_completed']);
    });
  });

  describe('Устойчивость к битому JSON и мусору в localStorage', () => {
    it('не кидает исключений и возвращает валидные данные при битом JSON во всех ключах', async () => {
      localStorage.setItem(SETTINGS_STORAGE_KEY, '{broken json');
      localStorage.setItem(ACTIVE_ROUNDS_STORAGE_KEY, '{broken json');
      localStorage.setItem(LEADERBOARD_STORAGE_KEY, '{broken json');
      localStorage.setItem(EVENTS_STORAGE_KEY, '{broken json');

      expect(() => loadSettings()).not.toThrow();
      const settings = loadSettings();
      expect(settings.theme).toBe('dark');
      expect(settings.locale).toBe('en');

      const client = new LocalGameClient();
      const board = await client.leaderboard();
      expect(board.length).toBeGreaterThan(0);
      expect(board.every((e) => e.playerId.startsWith('seed-performer-'))).toBe(true);

      const events = client.getEvents();
      expect(events).toEqual([]);

      // Также проверяем невалидные типы внутри валидного JSON
      localStorage.setItem(
        SETTINGS_STORAGE_KEY,
        JSON.stringify({
          locale: 'fr',
          theme: 'neon',
          nickname: '   ',
          mapStyle: { projection: 'mercator', palette: 'rainbow' },
        }),
      );
      localStorage.setItem(
        LEADERBOARD_STORAGE_KEY,
        JSON.stringify([{ broken: true }, null, 42, 'invalid']),
      );
      localStorage.setItem(EVENTS_STORAGE_KEY, JSON.stringify([null, { type: 123 }]));

      const sanitized = loadSettings();
      expect(sanitized.locale).toBe('en');
      expect(sanitized.theme).toBe('dark');
      expect(sanitized.nickname).not.toBe('Player');
      expect(sanitized.nickname.length).toBeGreaterThan(1);
      expect(sanitized.mapStyle).toEqual({
        projection: 'naturalEarth1',
        palette: 'midnight',
      });

      const recovered = await client.leaderboard();
      expect(recovered.length).toBeGreaterThan(0);
      expect(recovered.every((e) => e.playerId.startsWith('seed-performer-'))).toBe(true);
      expect(client.getEvents()).toEqual([]);
    });
  });

  describe('Режимы сложности, фильтрация лидерборда и телеметрия', () => {
    it('корректно адаптирует конфиг для easy, normal и hard и фильтрует лидерборд', async () => {
      const client = new LocalGameClient();
      const tierByTargetId = new Map(capitals.map((c) => [c.id, c.tier]));

      // Easy: только tier 1, 10000 мс
      const easyPlan = await client.createRound('capitals', 'seed-easy', 'easy');
      expect(easyPlan.difficulty).toBe('easy');
      for (const q of easyPlan.questions) {
        expect(q.timeLimitMs).toBe(10000);
        expect(tierByTargetId.get(q.targetId)).toBe(1);
      }

      // Normal: 7000 мс, 12 вопросов
      const normalPlan = await client.createRound('capitals', 'seed-normal', 'normal');
      expect(normalPlan.difficulty).toBe('normal');
      expect(normalPlan.questions).toHaveLength(12);
      for (const q of normalPlan.questions) {
        expect(q.timeLimitMs).toBe(7000);
      }

      // Hard: только tiers 2 и 3, 5000 мс
      const hardPlan = await client.createRound('capitals', 'seed-hard', 'hard');
      expect(hardPlan.difficulty).toBe('hard');
      for (const q of hardPlan.questions) {
        expect(q.timeLimitMs).toBe(5000);
        expect([2, 3]).toContain(tierByTargetId.get(q.targetId));
      }

      // Отправляем результаты во все 3 сложности с одинаковым идеальным попаданием (0 км, 1000 мс)
      // и ещё один раунд easy с мгновенным ответом (0 мс -> 100% от максимума)
      const easyPerfectPctPlan = await client.createRound('capitals', 'seed-easy-100', 'easy');
      await client.submitAnswers(
        easyPerfectPctPlan.roundId,
        easyPerfectPctPlan.questions.map((q) => ({ questionIndex: q.index, tap: q.point, elapsedMs: 0 })),
        'Easy100PctPlayer',
      );

      const easyRes = await client.submitAnswers(
        easyPlan.roundId,
        easyPlan.questions.map((q) => ({ questionIndex: q.index, tap: q.point, elapsedMs: 1000 })),
        'EasyPlayer',
      );
      const normalRes = await client.submitAnswers(
        normalPlan.roundId,
        normalPlan.questions.map((q) => ({ questionIndex: q.index, tap: q.point, elapsedMs: 1000 })),
        'NormalPlayer',
      );
      const hardRes = await client.submitAnswers(
        hardPlan.roundId,
        hardPlan.questions.map((q) => ({ questionIndex: q.index, tap: q.point, elapsedMs: 1000 })),
        'HardPlayer',
      );

      // Чем выше уровень сложности, тем больше очков при прочих равных (D20)
      expect(easyPlan.scoring.maxPoints).toBe(750);
      expect(normalPlan.scoring.maxPoints).toBe(1000);
      expect(hardPlan.scoring.maxPoints).toBe(1500);
      expect(easyRes.total).toBeLessThan(normalRes.total);
      expect(normalRes.total).toBeLessThan(hardRes.total);

      const allEntries = await client.leaderboard({ configId: 'capitals' });
      expect(allEntries.filter((e) => !e.playerId.startsWith('seed-performer-'))).toHaveLength(4);
      // В общем зачёте (без фильтра по сложности) на 1-м месте игрок со 100% от максимума (D22),
      // даже если его абсолютная сумма очков на easy (9000) меньше, чем у HardPlayer (~16200 из 18000 = 90%)
      expect(allEntries[0]!.nickname).toBe('Easy100PctPlayer');

      const easyOnly = await client.leaderboard({ configId: 'capitals', difficulty: 'easy' });
      const easyPlayers = easyOnly.filter((e) => !e.playerId.startsWith('seed-performer-'));
      expect(easyPlayers).toHaveLength(2);
      expect(easyOnly[0]!.nickname).toBe('Easy100PctPlayer');
      expect(easyPlayers[1]!.nickname).toBe('EasyPlayer');

      const hardOnly = await client.leaderboard({ configId: 'capitals', difficulty: 'hard' });
      expect(hardOnly.filter((e) => !e.playerId.startsWith('seed-performer-'))).toHaveLength(1);
      expect(hardOnly[0]!.nickname).toBe('HardPlayer');

      const unknownConfig = await client.leaderboard({ configId: 'nonexistent' });
      expect(unknownConfig).toHaveLength(0);

      // Проверяем события телеметрии
      const events = client.getEvents();
      expect(events.filter((e) => e.type === 'round_started')).toHaveLength(4);
      expect(events.filter((e) => e.type === 'round_completed')).toHaveLength(4);

      // Очистка данных
      client.clearAll();
      const afterClear = await client.leaderboard();
      expect(afterClear.length).toBeGreaterThan(0);
      expect(afterClear.every((e) => e.playerId.startsWith('seed-performer-'))).toBe(true);
      expect(client.getEvents()).toEqual([]);

      resetAllLocalData();
    });
  });

  describe('Темы (паки) и внедряемые цели targetsFor', () => {
    const europeConfig: RoundConfig = {
      id: 'europe-test',
      title: { en: 'Europe test', ru: 'Европа тест' },
      task: { en: 'Find the landmark', ru: 'Найди достопримечательность' },
      region: 'europe',
      difficulty: 'normal',
      source: { dataset: 'europe-test' },
      questionCount: 3,
      timeLimitMs: 7000,
      order: 'random',
      scoring: { maxPoints: 1000, perfectRadiusKm: 25, zeroRadiusKm: 1500, k: 100, minTimeFactor: 0.5 },
    };
    const emptyConfig: RoundConfig = { ...europeConfig, id: 'empty-test', region: 'world' };

    const makeTarget = (id: string, lat: number, lon: number, tier: 1 | 2 | 3 = 1): Target => ({
      id,
      kind: 'birthplace',
      name: { en: `Person ${id}` },
      place: { en: `City ${id}`, ru: `Город ${id}` },
      point: { lat, lon },
      tier,
      countryCode: 'XX',
      countryName: { en: 'Country' },
    });

    const europeTargets: Target[] = [
      makeTarget('a', 48.85, 2.35),
      makeTarget('b', 52.52, 13.4),
      makeTarget('c', 41.9, 12.5),
      makeTarget('d', 59.33, 18.07, 3),
      // Вне рамки Европы — в раунд не попадает
      makeTarget('tokyo', 35.68, 139.65),
    ];

    const makeClient = () =>
      new LocalGameClient({
        configs: [europeConfig, emptyConfig],
        targetsFor: (id) => (id === 'europe-test' ? europeTargets : []),
      });

    it('строит раунд из целей своей темы, переносит task/region/place и не берёт цели вне региона', async () => {
      const client = makeClient();
      const plan = await client.createRound('europe-test', 'seed-eu');
      expect(plan.region).toBe('europe');
      expect(plan.task?.en).toBe('Find the landmark');
      expect(plan.questions).toHaveLength(3);
      for (const q of plan.questions) {
        expect(q.targetId).not.toBe('tokyo');
        expect(q.place?.en).toMatch(/^City /);
      }
    });

    it('считает доступность тем по сложности и не падает на темах без целей', async () => {
      const client = makeClient();
      expect(client.countEligibleTargets('europe-test', 'normal')).toBe(4);
      expect(client.canCreateRound('europe-test', 'normal')).toBe(true);
      expect(client.canCreateRound('europe-test', 'easy')).toBe(true);
      // hard берёт только тиры 2–3: одна цель — мало для раунда из 3 вопросов
      expect(client.canCreateRound('europe-test', 'hard')).toBe(false);
      expect(client.canCreateRound('empty-test', 'normal')).toBe(false);
      expect(client.canCreateRound('unknown', 'normal')).toBe(false);
      expect(client.playableConfigs('normal').map((c) => c.id)).toEqual(['europe-test']);

      await expect(client.createRound('empty-test', 'seed')).rejects.toThrow(/Not enough targets/);
      await expect(client.createRound('unknown', 'seed')).rejects.toThrow(/Unknown round config/);
    });

    it('по умолчанию цели берутся из паков контента; быстрая игра выбирает случайную играбельную тему', () => {
      expect(defaultTargetsFor('capitals')).toBe(capitals);
      expect(defaultTargetsFor('no-such-pack')).toEqual([]);

      const configs = [europeConfig, emptyConfig];
      expect(pickQuickPlayConfig([])).toBeNull();
      const picked = new Set(
        Array.from({ length: 40 }, (_, i) => pickQuickPlayConfig(configs, `seed-${i}`)!.id),
      );
      expect(picked).toEqual(new Set(['europe-test', 'empty-test']));
      // Один и тот же seed — один и тот же выбор
      expect(pickQuickPlayConfig(configs, 'fixed')).toBe(pickQuickPlayConfig(configs, 'fixed'));
    });
  });

  describe('Смешной ник и шуточный лидерборд (D43, D44)', () => {
    it('пустой или старый ник Player заменяется на имя животного', () => {
      const first = loadSettings();
      expect(first.nickname).not.toBe('Player');
      expect(first.nickname.length).toBeGreaterThan(1);

      localStorage.setItem(
        SETTINGS_STORAGE_KEY,
        JSON.stringify({ ...first, nickname: 'Player' }),
      );
      const migrated = loadSettings();
      expect(migrated.nickname).not.toBe('Player');
    });

    it('пишет playerId и ник в долгоживущую cookie и восстанавливает их, если localStorage очищен (D47)', () => {
      const first = loadSettings();
      saveSettings({ nickname: 'CookieHero' });
      const cookie = readPlayerCookie();
      expect(cookie).toContain(first.playerId);
      expect(cookie).toContain('CookieHero');

      localStorage.removeItem(SETTINGS_STORAGE_KEY);
      const restored = loadSettings();
      expect(restored.playerId).toBe(first.playerId);
      expect(restored.nickname).toBe('CookieHero');
    });

    it('в каждом режиме 3 шуточных результата исполнителей в диапазоне 30–50% от максимума', async () => {
      const client = new LocalGameClient();
      const board = await client.leaderboard({ limit: 100 });
      const jokes = board.filter((e) => e.playerId.startsWith('seed-performer-'));
      expect(jokes.length).toBe(roundConfigs.length * 3 * 3);

      const names = new Set(jokes.map((e) => e.nickname));
      expect(names.has('Elvis Presley')).toBe(true);
      expect([...names].some((n) => /Taylor Swift|Тейлор Свифт/.test(n))).toBe(true);
      expect([...names].some((n) => /Celine Dion|Селин Дион/.test(n))).toBe(true);

      const modes = new Map<string, number>();
      for (const entry of jokes) {
        const key = `${entry.configId}:${entry.difficulty}`;
        modes.set(key, (modes.get(key) ?? 0) + 1);
        const pct = Math.round((entry.total / entry.maxPossible) * 100);
        expect(pct).toBeGreaterThanOrEqual(30);
        expect(pct).toBeLessThanOrEqual(50);
      }
      expect(modes.size).toBe(roundConfigs.length * 3);
      expect([...modes.values()].every((n) => n === 3)).toBe(true);
    });
  });
});
