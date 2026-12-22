// @vitest-environment jsdom
// HttpGameClient: успешный ответ API и фолбэк на локальную игру (D49).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpGameClient } from '../src/services/http-game-client.js';
import { LocalGameClient } from '../src/services/local-game-client.js';
import { loadSettings } from '../src/services/settings-store.js';

describe('HttpGameClient', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('берёт раунд с сервера и сдаёт ответы туда же', async () => {
    const local = new LocalGameClient();
    const serverPlan = await local.createRound('capitals', 'server-seed', 'normal');
    const answers = serverPlan.questions.map((question) => ({
      questionIndex: question.index,
      tap: question.point,
      elapsedMs: 400,
    }));

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/rounds' && init?.method === 'POST') {
        return new Response(JSON.stringify(serverPlan), { status: 201 });
      }
      if (url.includes('/answers')) {
        return new Response(
          JSON.stringify({
            roundId: serverPlan.roundId,
            configId: 'capitals',
            seed: serverPlan.seed,
            total: 12000,
            maxPossible: 12000,
            results: [],
            completedAt: '2026-12-21T00:00:00.000Z',
          }),
          { status: 200 },
        );
      }
      return new Response('no', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const client = new HttpGameClient(new LocalGameClient());
    const plan = await client.createRound('capitals', undefined, 'normal');
    expect(plan.roundId).toBe(serverPlan.roundId);
    const result = await client.submitAnswers(plan.roundId, answers, 'Капибара');
    expect(result.total).toBe(12000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const submitBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body));
    expect(submitBody.playerId).toBe(loadSettings().playerId);
  });

  it('если API недоступно, играет локально', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      }),
    );
    const local = new LocalGameClient();
    const client = new HttpGameClient(local);
    const plan = await client.createRound('capitals', 'offline-seed', 'easy');
    expect(plan.questions).toHaveLength(12);
    const answers = plan.questions.map((question) => ({
      questionIndex: question.index,
      tap: question.point,
      elapsedMs: 300,
    }));
    const result = await client.submitAnswers(plan.roundId, answers, 'Локальный');
    expect(result.total).toBeGreaterThan(0);
    const board = await client.leaderboard({ configId: 'capitals', difficulty: 'easy' });
    expect(board.some((entry) => entry.nickname === 'Локальный' && entry.isLocal)).toBe(true);
  });
});
