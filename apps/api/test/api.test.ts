// API на PGlite: создание раунда, пересчёт очков, лидерборд и защита от мусора (D6, D48).

import { scoreRound, type Answer, type RoundPlan } from '@geo/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import type { Db } from '../src/db.js';
import { migrate } from '../src/migrate.js';
import { openPglite } from '../src/pglite-db.js';

const PLAYER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

describe('GeoDarts API', () => {
  let db: Db;
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    db = await openPglite();
    await migrate(db, { createSchema: true });
    app = await buildApp(db);
  });

  afterEach(async () => {
    await app.close();
    await db.close();
  });

  it('health отвечает ok', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });

  it('создаёт раунд, пересчитывает очки и пишет лидерборд', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/rounds',
      payload: { configId: 'capitals', difficulty: 'normal', playerId: PLAYER },
    });
    expect(created.statusCode).toBe(201);
    const plan = created.json() as RoundPlan;
    expect(plan.questions).toHaveLength(12);
    expect(plan.configId).toBe('capitals');

    const answers: Answer[] = plan.questions.map((question) => ({
      questionIndex: question.index,
      tap: question.point,
      elapsedMs: 500,
    }));
    const expected = scoreRound(plan, answers, undefined, '2026-12-21T00:00:00.000Z');

    const submitted = await app.inject({
      method: 'POST',
      url: `/api/rounds/${plan.roundId}/answers`,
      payload: { playerId: PLAYER, nickname: 'Капибара', answers },
    });
    expect(submitted.statusCode).toBe(200);
    const result = submitted.json() as { total: number; maxPossible: number };
    expect(result.total).toBe(expected.total);
    expect(result.maxPossible).toBe(expected.maxPossible);

    const board = await app.inject({ method: 'GET', url: '/api/leaderboard?configId=capitals' });
    expect(board.statusCode).toBe(200);
    const entries = board.json() as Array<{ nickname: string; total: number; isLocal: boolean }>;
    expect(entries).toHaveLength(1);
    expect(entries[0]?.nickname).toBe('Капибара');
    expect(entries[0]?.total).toBe(expected.total);
    expect(entries[0]?.isLocal).toBe(false);

    const stats = await db.query<{ attempts: number; answered: number }>(
      'SELECT attempts, answered FROM target_stats WHERE target_id = $1',
      [plan.questions[0]!.targetId],
    );
    expect(stats[0]?.attempts).toBe(1);
    expect(stats[0]?.answered).toBe(1);
  });

  it('отклоняет повторную сдачу, чужого игрока и мусор', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/rounds',
      payload: { configId: 'capitals', playerId: PLAYER },
    });
    const plan = created.json() as RoundPlan;
    const answers: Answer[] = plan.questions.map((question) => ({
      questionIndex: question.index,
      tap: null,
      elapsedMs: 7000,
    }));

    const foreign = await app.inject({
      method: 'POST',
      url: `/api/rounds/${plan.roundId}/answers`,
      payload: { playerId: OTHER, nickname: 'Чужой', answers },
    });
    expect(foreign.statusCode).toBe(403);

    const first = await app.inject({
      method: 'POST',
      url: `/api/rounds/${plan.roundId}/answers`,
      payload: { playerId: PLAYER, nickname: 'Свой', answers },
    });
    expect(first.statusCode).toBe(200);

    const again = await app.inject({
      method: 'POST',
      url: `/api/rounds/${plan.roundId}/answers`,
      payload: { playerId: PLAYER, nickname: 'Свой', answers },
    });
    expect(again.statusCode).toBe(409);

    const bad = await app.inject({
      method: 'POST',
      url: '/api/rounds',
      payload: { configId: 'capitals', playerId: 'not-a-uuid' },
    });
    expect(bad.statusCode).toBe(400);

    const unknown = await app.inject({
      method: 'POST',
      url: '/api/rounds',
      payload: { configId: 'no-such-pack', playerId: PLAYER },
    });
    expect(unknown.statusCode).toBe(404);
  });

  it('пишет событие и отвергает неизвестный тип', async () => {
    const ok = await app.inject({
      method: 'POST',
      url: '/api/events',
      payload: { type: 'share_clicked', playerId: PLAYER, payload: { roundId: 'r1' } },
    });
    expect(ok.statusCode).toBe(204);

    const bad = await app.inject({
      method: 'POST',
      url: '/api/events',
      payload: { type: 'hack', playerId: PLAYER, payload: {} },
    });
    expect(bad.statusCode).toBe(400);
  });
});
