// Модуль оценки ответов и раундов (RatingEvaluator, решение D18).
// В MVP использует фиксированные эвристические пороги; при подключении бэкенда
// в этот же интерфейс подставляются перцентили по накопленной статистике игроков.

import type { Difficulty, ScoringParams, TargetTier } from './types.js';

export type QuestionGrade = 'perfect' | 'excellent' | 'good' | 'fair' | 'poor' | 'timeout';

export type RoundGrade = 'excellent' | 'good' | 'fair' | 'poor';

/**
 * Множители максимальных очков по уровню сложности (решение D20):
 * чем выше сложность, тем больше очков можно заработать при прочих равных.
 */
export const DIFFICULTY_SCORE_MULTIPLIER: Record<Difficulty, number> = {
  easy: 0.75,
  normal: 1.0,
  hard: 1.5,
};

export const DIFFICULTY_TIME_LIMIT_MS: Record<Difficulty, number> = {
  easy: 10000,
  normal: 7000,
  hard: 5000,
};

export function applyDifficultyToScoring(
  baseScoring: ScoringParams,
  difficulty: Difficulty,
): ScoringParams {
  const multiplier = DIFFICULTY_SCORE_MULTIPLIER[difficulty] ?? 1.0;
  return {
    ...baseScoring,
    maxPoints: Math.round(baseScoring.maxPoints * multiplier),
  };
}

export function computeScorePercentage(totalPoints: number, maxPossiblePoints: number): number {
  if (
    !Number.isFinite(totalPoints) ||
    !Number.isFinite(maxPossiblePoints) ||
    maxPossiblePoints <= 0
  ) {
    return 0;
  }
  const pct = Math.round((totalPoints / maxPossiblePoints) * 100);
  return Math.max(0, Math.min(100, pct));
}

export interface QuestionThresholds {
  /** До этого расстояния (включительно) — идеальное попадание */
  perfectKm: number;
  /** До этого расстояния — великолепно */
  excellentKm: number;
  /** До этого расстояния — неплохо / хорошо */
  goodKm: number;
  /** До этого расстояния — бывает лучше; свыше — далеко */
  fairKm: number;
}

export interface RoundRatioThresholds {
  /** Доля от maxPossible для «Великолепно» (например 0.8 = 80%) */
  excellentRatio: number;
  /** Доля от maxPossible для «Неплохо» (например 0.55 = 55%) */
  goodRatio: number;
  /** Доля от maxPossible для «Бывает лучше» (например 0.3 = 30%) */
  fairRatio: number;
}

export interface RatingThresholds {
  question: QuestionThresholds;
  round: RoundRatioThresholds;
}

/** Статистика по конкретной цели (для динамического пересчёта сложности и порогов в будущем) */
export interface TargetPlayerStats {
  targetId: string;
  attemptsCount: number;
  medianDistanceKm: number;
  p25DistanceKm: number;
  p75DistanceKm: number;
  timeoutRate: number;
}

export interface RatingEvaluator {
  evaluateQuestion(distanceKm: number | null, thresholds?: QuestionThresholds): QuestionGrade;
  evaluateRound(
    totalPoints: number,
    maxPossiblePoints: number,
    thresholds?: RoundRatioThresholds,
  ): RoundGrade;
  estimateTargetTierFromStats(stats: TargetPlayerStats): TargetTier;
}

export const DEFAULT_RATING_THRESHOLDS: RatingThresholds = {
  question: {
    perfectKm: 150,
    excellentKm: 500,
    goodKm: 1500,
    fairKm: 3500,
  },
  round: {
    excellentRatio: 0.8,
    goodRatio: 0.55,
    fairRatio: 0.3,
  },
};

export function evaluateQuestionGrade(
  distanceKm: number | null,
  thresholds: QuestionThresholds = DEFAULT_RATING_THRESHOLDS.question,
): QuestionGrade {
  if (distanceKm === null || !Number.isFinite(distanceKm) || distanceKm < 0) {
    return 'timeout';
  }
  if (distanceKm <= thresholds.perfectKm) {
    return 'perfect';
  }
  if (distanceKm <= thresholds.excellentKm) {
    return 'excellent';
  }
  if (distanceKm <= thresholds.goodKm) {
    return 'good';
  }
  if (distanceKm <= thresholds.fairKm) {
    return 'fair';
  }
  return 'poor';
}

export function evaluateRoundGrade(
  totalPoints: number,
  maxPossiblePoints: number,
  thresholds: RoundRatioThresholds = DEFAULT_RATING_THRESHOLDS.round,
): RoundGrade {
  if (
    !Number.isFinite(totalPoints) ||
    !Number.isFinite(maxPossiblePoints) ||
    maxPossiblePoints <= 0
  ) {
    return 'poor';
  }
  const ratio = Math.max(0, Math.min(1, totalPoints / maxPossiblePoints));
  if (ratio >= thresholds.excellentRatio) {
    return 'excellent';
  }
  if (ratio >= thresholds.goodRatio) {
    return 'good';
  }
  if (ratio >= thresholds.fairRatio) {
    return 'fair';
  }
  return 'poor';
}

/**
 * Определение уровня сложности цели (tier 1|2|3) по статистике ответов игроков (задел под D18).
 * Если данных мало (< 20 попыток), возвращает средний уровень 2.
 */
export function estimateTargetTierFromStats(stats: TargetPlayerStats): TargetTier {
  if (stats.attemptsCount < 20) {
    return 2;
  }
  if (stats.medianDistanceKm <= 450 && stats.timeoutRate <= 0.15) {
    return 1;
  }
  if (stats.medianDistanceKm >= 1400 || stats.timeoutRate >= 0.35) {
    return 3;
  }
  return 2;
}

export const defaultRatingEvaluator: RatingEvaluator = {
  evaluateQuestion: evaluateQuestionGrade,
  evaluateRound: evaluateRoundGrade,
  estimateTargetTierFromStats,
};
