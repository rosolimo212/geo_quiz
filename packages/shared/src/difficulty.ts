// Масштабирование конфига раунда по выбранной сложности (D20).
// Один и тот же расчёт используют клиент и сервер.

import { applyDifficultyToScoring, DIFFICULTY_TIME_LIMIT_MS } from './ratings.js';
import type { Difficulty, RoundConfig } from './types.js';

export function adaptConfigForDifficulty(
  base: RoundConfig,
  difficultyOverride?: Difficulty,
): RoundConfig {
  const effectiveDifficulty: Difficulty = difficultyOverride ?? base.difficulty;
  const scaledScoring = applyDifficultyToScoring(base.scoring, effectiveDifficulty);
  const timeLimitMs = DIFFICULTY_TIME_LIMIT_MS[effectiveDifficulty] ?? base.timeLimitMs;
  const baseFilter = base.source.filter ? { ...base.source.filter } : {};

  if (effectiveDifficulty === 'easy') {
    return {
      ...base,
      difficulty: 'easy',
      timeLimitMs,
      scoring: scaledScoring,
      source: {
        ...base.source,
        filter: {
          ...baseFilter,
          tiers: [1],
        },
      },
    };
  }

  if (effectiveDifficulty === 'hard') {
    return {
      ...base,
      difficulty: 'hard',
      timeLimitMs,
      scoring: scaledScoring,
      source: {
        ...base.source,
        filter: {
          ...baseFilter,
          tiers: [2, 3],
        },
      },
    };
  }

  // normal — все цели темы, базовое время и множитель очков 1.0
  const { tiers: _ignoredTiers, ...restFilter } = baseFilter;
  return {
    ...base,
    difficulty: 'normal',
    timeLimitMs,
    scoring: scaledScoring,
    source: {
      ...base.source,
      filter: restFilter,
    },
  };
}
