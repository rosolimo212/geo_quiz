// @vitest-environment jsdom
// Тесты клиентского хранилища настроек и LocalGameClient (D10, D12, D14, D17).

import { beforeEach, describe, expect, it } from 'vitest';
import { capitals } from '@geo/content';
import type { Answer } from '@geo/shared';
import {
  ACTIVE_ROUNDS_STORAGE_KEY,
  EVENTS_STORAGE_KEY,
  LEADERBOARD_STORAGE_KEY,
  loadSettings,
  resetAllLocalData,
  saveSettings,
  SETTINGS_STORAGE_KEY,
} from '../src/services/settings-store.js';
import { LocalGameClient } from '../src/services/local-game-client.js';

describe('settings-store & LocalGameClient', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('settings-store', () => {
    it('возвращает дефолтные настройки (locale=ru, theme=dark, midnight/naturalEarth1) и сохраняет playerId', () => {
      const s1 = loadSettings();
      expect(s1.locale).toBe('ru');
      expect(s1.theme).toBe('dark');
      expect(s1.nickname).toBe('Player');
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
      expect(board).toHaveLength(2);
      expect(board[0]!.nickname).toBe('Alice');
      expect(board[0]!.total).toBe(res1.total);
      expect(board[0]!.avgDistanceKm).toBe(0);
      expect(board[0]!.isLocal).toBe(true);

      expect(board[1]!.nickname).toBe('Bob');
      expect(board[1]!.total).toBe(0);
      expect(board[1]!.avgDistanceKm).toBe(5000);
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
      expect(board).toHaveLength(1);
      expect(board[0]!.nickname).toBe('Survivor');
      expect(board[0]!.roundId).toBe(plan.roundId);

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
      expect(settings.locale).toBe('ru');

      const client = new LocalGameClient();
      const board = await client.leaderboard();
      expect(board).toEqual([]);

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
      expect(sanitized.locale).toBe('ru');
      expect(sanitized.theme).toBe('dark');
      expect(sanitized.nickname).toBe('Player');
      expect(sanitized.mapStyle).toEqual({
        projection: 'naturalEarth1',
        palette: 'midnight',
      });

      expect(await client.leaderboard()).toEqual([]);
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

      // Отправляем результаты во все 3 сложности
      await client.submitAnswers(
        easyPlan.roundId,
        easyPlan.questions.map((q) => ({ questionIndex: q.index, tap: q.point, elapsedMs: 1000 })),
        'EasyPlayer',
      );
      await client.submitAnswers(
        normalPlan.roundId,
        normalPlan.questions.map((q) => ({ questionIndex: q.index, tap: q.point, elapsedMs: 2000 })),
        'NormalPlayer',
      );
      await client.submitAnswers(
        hardPlan.roundId,
        hardPlan.questions.map((q) => ({ questionIndex: q.index, tap: q.point, elapsedMs: 1500 })),
        'HardPlayer',
      );

      const allEntries = await client.leaderboard({ configId: 'capitals' });
      expect(allEntries).toHaveLength(3);

      const easyOnly = await client.leaderboard({ configId: 'capitals', difficulty: 'easy' });
      expect(easyOnly).toHaveLength(1);
      expect(easyOnly[0]!.nickname).toBe('EasyPlayer');

      const hardOnly = await client.leaderboard({ configId: 'capitals', difficulty: 'hard' });
      expect(hardOnly).toHaveLength(1);
      expect(hardOnly[0]!.nickname).toBe('HardPlayer');

      const unknownConfig = await client.leaderboard({ configId: 'nonexistent' });
      expect(unknownConfig).toHaveLength(0);

      // Проверяем события телеметрии
      const events = client.getEvents();
      expect(events.filter((e) => e.type === 'round_started')).toHaveLength(3);
      expect(events.filter((e) => e.type === 'round_completed')).toHaveLength(3);

      // Очистка данных
      client.clearAll();
      expect(await client.leaderboard()).toEqual([]);
      expect(client.getEvents()).toEqual([]);

      resetAllLocalData();
    });
  });
});
