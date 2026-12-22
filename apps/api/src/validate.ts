// Проверка входных данных API. Мусор не должен попадать в БД и в пересчёт очков.

import { AnswerSchema } from '@geo/shared';
import { z } from 'zod';

export const PlayerIdSchema = z
  .string()
  .trim()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    'playerId must be a UUID',
  );

export const NicknameSchema = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .refine((value) => !/[\u0000-\u001F]/.test(value), 'nickname contains control characters');

export const DifficultySchema = z.enum(['easy', 'normal', 'hard']);

export const CreateRoundBodySchema = z
  .object({
    configId: z.string().trim().min(1).max(64),
    difficulty: DifficultySchema.optional(),
    playerId: PlayerIdSchema,
  })
  .strict();

export const SubmitAnswersBodySchema = z
  .object({
    playerId: PlayerIdSchema,
    nickname: NicknameSchema,
    answers: z.array(AnswerSchema).max(100),
  })
  .strict();

export const LeaderboardQuerySchema = z.object({
  configId: z.string().trim().min(1).max(64).optional(),
  difficulty: DifficultySchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const EventBodySchema = z
  .object({
    type: z.enum([
      'round_started',
      'question_answered',
      'question_timeout',
      'round_completed',
      'settings_changed',
      'share_clicked',
    ]),
    playerId: PlayerIdSchema,
    payload: z.record(z.unknown()).default({}),
  })
  .strict();
