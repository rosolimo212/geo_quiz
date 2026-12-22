// Серверная логика раундов: выдача плана, пересчёт очков, лидерборд и статистика целей.

import { getPackTargets, getRoundConfig, roundConfigs } from '@geo/content';
import {
  adaptConfigForDifficulty,
  computeScorePercentage,
  createRoundPlan,
  isPointInRegion,
  scoreRound,
  type Answer,
  type Difficulty,
  type LeaderboardEntry,
  type LeaderboardFilter,
  type RoundPlan,
  type RoundResult,
  type Target,
  type TelemetryEvent,
} from '@geo/shared';
import type { Db } from './db.js';

const FALLBACK_MISSED_DISTANCE_KM = 5000;
const DEFAULT_LEADERBOARD_LIMIT = 50;

export class ApiError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

function regionTargets(configId: string): Target[] {
  const config = getRoundConfig(configId);
  return getPackTargets(configId).filter((target) => isPointInRegion(target.point, config.region));
}

function averages(result: RoundResult): { avgDistanceKm: number; avgElapsedMs: number } {
  const distances = result.results
    .map((item) => item.distanceKm)
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  const avgDistanceKm =
    distances.length > 0
      ? Math.round(distances.reduce((sum, value) => sum + value, 0) / distances.length)
      : FALLBACK_MISSED_DISTANCE_KM;
  const avgElapsedMs =
    result.results.length > 0
      ? Math.round(
          result.results.reduce((sum, item) => sum + item.elapsedMs, 0) / result.results.length,
        )
      : 0;
  return { avgDistanceKm, avgElapsedMs };
}

export class GameService {
  constructor(private readonly db: Db) {}

  async health(): Promise<void> {
    await this.db.query('SELECT 1 AS ok');
  }

  async createRound(input: {
    configId: string;
    difficulty?: Difficulty;
    playerId: string;
  }): Promise<RoundPlan> {
    let base;
    try {
      base = getRoundConfig(input.configId);
    } catch {
      throw new ApiError(404, `Unknown round config: ${input.configId}`);
    }
    if (!roundConfigs.some((config) => config.id === input.configId)) {
      throw new ApiError(404, `Unknown round config: ${input.configId}`);
    }

    const effective = adaptConfigForDifficulty(base, input.difficulty);
    const seed = crypto.randomUUID();
    const roundId = newId(`round-${effective.id}`);
    let plan: RoundPlan;
    try {
      plan = createRoundPlan(effective, regionTargets(base.id), seed, roundId);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Cannot create round';
      throw new ApiError(400, message);
    }

    await this.db.query(
      `INSERT INTO rounds (round_id, player_id, config_id, difficulty, seed, plan)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [plan.roundId, input.playerId, plan.configId, plan.difficulty, plan.seed, JSON.stringify(plan)],
    );
    return plan;
  }

  async submitAnswers(input: {
    roundId: string;
    playerId: string;
    nickname: string;
    answers: Answer[];
  }): Promise<RoundResult> {
    return this.db.transaction(async (tx) => {
      const rows = await tx.query<{
        player_id: string;
        submitted_at: string | null;
        plan: RoundPlan | string;
      }>('SELECT player_id, submitted_at, plan FROM rounds WHERE round_id = $1 FOR UPDATE', [
        input.roundId,
      ]);
      const row = rows[0];
      if (!row) throw new ApiError(404, 'Round not found');
      if (row.player_id !== input.playerId) throw new ApiError(403, 'Round belongs to another player');
      if (row.submitted_at) throw new ApiError(409, 'Round already submitted');

      const plan = typeof row.plan === 'string' ? (JSON.parse(row.plan) as RoundPlan) : row.plan;
      const seen = new Set<number>();
      for (const answer of input.answers) {
        if (answer.questionIndex >= plan.questions.length) {
          throw new ApiError(400, 'Answer index is outside the round');
        }
        if (seen.has(answer.questionIndex)) {
          throw new ApiError(400, 'Duplicate answer index');
        }
        seen.add(answer.questionIndex);
      }

      // Очки считает только сервер той же функцией, что и клиент (D5, D48)
      const result = scoreRound(plan, input.answers);
      const { avgDistanceKm, avgElapsedMs } = averages(result);

      await tx.query('UPDATE rounds SET submitted_at = now() WHERE round_id = $1', [plan.roundId]);
      await tx.query(
        `INSERT INTO round_results (
           round_id, player_id, nickname, config_id, difficulty,
           total, max_possible, avg_distance_km, avg_elapsed_ms, result, completed_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11)`,
        [
          plan.roundId,
          input.playerId,
          input.nickname,
          plan.configId,
          plan.difficulty,
          result.total,
          result.maxPossible,
          avgDistanceKm,
          avgElapsedMs,
          JSON.stringify(result),
          result.completedAt,
        ],
      );

      for (const item of result.results) {
        const answered = item.tap !== null && item.distanceKm !== null;
        await tx.query(
          `INSERT INTO target_stats (
             target_id, attempts, answered, timeouts, sum_distance_km, sum_points, updated_at
           ) VALUES ($1, 1, $2, $3, $4, $5, now())
           ON CONFLICT (target_id) DO UPDATE SET
             attempts = target_stats.attempts + 1,
             answered = target_stats.answered + EXCLUDED.answered,
             timeouts = target_stats.timeouts + EXCLUDED.timeouts,
             sum_distance_km = target_stats.sum_distance_km + EXCLUDED.sum_distance_km,
             sum_points = target_stats.sum_points + EXCLUDED.sum_points,
             updated_at = now()`,
          [
            item.targetId,
            answered ? 1 : 0,
            answered ? 0 : 1,
            answered ? item.distanceKm : 0,
            item.points,
          ],
        );
      }

      return result;
    });
  }

  async leaderboard(filter: LeaderboardFilter = {}): Promise<LeaderboardEntry[]> {
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (filter.configId) {
      params.push(filter.configId);
      clauses.push(`config_id = $${params.length}`);
    }
    if (filter.difficulty) {
      params.push(filter.difficulty);
      clauses.push(`difficulty = $${params.length}`);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = await this.db.query<{
      round_id: string;
      player_id: string;
      nickname: string;
      config_id: string;
      difficulty: Difficulty;
      total: number;
      max_possible: number;
      avg_distance_km: number;
      avg_elapsed_ms: number;
      completed_at: string | Date;
    }>(
      `SELECT round_id, player_id, nickname, config_id, difficulty,
              total, max_possible, avg_distance_km, avg_elapsed_ms, completed_at
       FROM round_results ${where}`,
      params,
    );

    const entries: LeaderboardEntry[] = rows.map((row) => ({
      id: row.round_id,
      roundId: row.round_id,
      playerId: row.player_id,
      nickname: row.nickname,
      configId: row.config_id,
      difficulty: row.difficulty,
      total: Number(row.total),
      maxPossible: Number(row.max_possible),
      avgDistanceKm: Number(row.avg_distance_km),
      avgElapsedMs: Number(row.avg_elapsed_ms),
      completedAt:
        row.completed_at instanceof Date ? row.completed_at.toISOString() : String(row.completed_at),
      isLocal: false,
    }));

    entries.sort((a, b) => {
      if (!filter.difficulty) {
        const pctA = computeScorePercentage(a.total, a.maxPossible);
        const pctB = computeScorePercentage(b.total, b.maxPossible);
        if (pctB !== pctA) return pctB - pctA;
      }
      if (b.total !== a.total) return b.total - a.total;
      if (a.avgDistanceKm !== b.avgDistanceKm) return a.avgDistanceKm - b.avgDistanceKm;
      return a.avgElapsedMs - b.avgElapsedMs;
    });

    const limit =
      filter.limit !== undefined && filter.limit > 0 ? filter.limit : DEFAULT_LEADERBOARD_LIMIT;
    return entries.slice(0, limit);
  }

  async logEvent(event: Omit<TelemetryEvent, 'timestamp'>): Promise<void> {
    await this.db.query(
      'INSERT INTO events (type, player_id, payload) VALUES ($1, $2, $3::jsonb)',
      [event.type, event.playerId, JSON.stringify(event.payload ?? {})],
    );
  }
}
