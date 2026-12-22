// HTTP-маршруты GeoDarts (D48). Сборка приложения отделена от listen, чтобы тесты звали inject.

import Fastify, { type FastifyInstance } from 'fastify';
import type { Db } from './db.js';
import { ApiError, GameService } from './game-service.js';
import {
  CreateRoundBodySchema,
  EventBodySchema,
  LeaderboardQuerySchema,
  SubmitAnswersBodySchema,
} from './validate.js';

export async function buildApp(db: Db): Promise<FastifyInstance> {
  const app = Fastify({
    logger: false,
    bodyLimit: 64 * 1024,
  });
  const game = new GameService(db);

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ApiError) {
      return reply.code(error.statusCode).send({ error: error.message });
    }
    const err = error as { statusCode?: number; message?: string };
    const status = typeof err.statusCode === 'number' ? err.statusCode : 500;
    const message = status >= 500 ? 'Internal error' : (err.message ?? 'Request failed');
    return reply.code(status).send({ error: message });
  });

  app.get('/api/health', async () => {
    await game.health();
    return { ok: true };
  });

  app.post('/api/rounds', async (request, reply) => {
    const parsed = CreateRoundBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid round request' });
    }
    const plan = await game.createRound(parsed.data);
    return reply.code(201).send(plan);
  });

  app.post('/api/rounds/:roundId/answers', async (request, reply) => {
    const roundId = (request.params as { roundId: string }).roundId;
    const parsed = SubmitAnswersBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid answers' });
    }
    const result = await game.submitAnswers({ roundId, ...parsed.data });
    return reply.send(result);
  });

  app.get('/api/leaderboard', async (request, reply) => {
    const parsed = LeaderboardQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid leaderboard filter' });
    }
    const entries = await game.leaderboard(parsed.data);
    return reply.send(entries);
  });

  app.post('/api/events', async (request, reply) => {
    const parsed = EventBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid event' });
    }
    await game.logEvent(parsed.data);
    return reply.code(204).send();
  });

  return app;
}
