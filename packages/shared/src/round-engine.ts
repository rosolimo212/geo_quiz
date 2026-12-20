// Генератор раундов (RoundEngine): детерминированный PRNG по строковому seed,
// фильтрация целей по конфигу, сборка плана раунда и подсчёт итогового результата.

import { stripCountryFromHint } from './pack.js';
import { scoreQuestion } from './scoring.js';
import type {
  Answer,
  LocalizedText,
  Question,
  RoundConfig,
  RoundPlan,
  RoundResult,
  ScoringParams,
  Target,
} from './types.js';

function questionHint(target: Target, config: RoundConfig): LocalizedText | undefined {
  if (config.placeHint === false) {
    return undefined;
  }
  if (config.countryHint === false) {
    return stripCountryFromHint(target.hint, target.countryName);
  }
  return target.hint ?? target.countryName;
}

/**
 * Хеш строки в 32-битное беззнаковое число (FNV-1a).
 */
export function hashSeed(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/**
 * Детерминированный генератор псевдослучайных чисел [0, 1) (Mulberry32).
 */
export function createSeededRng(seed: string): () => number {
  let state = hashSeed(seed) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Детерминированное перемешивание массива (Фишер — Йетс) без мутации исходного.
 */
export function deterministicShuffle<T>(items: readonly T[], seed: string): T[] {
  const result = [...items];
  const rng = createSeededRng(seed);
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = result[i]!;
    result[i] = result[j]!;
    result[j] = tmp;
  }
  return result;
}

export function filterTargets(targets: readonly Target[], config: RoundConfig): Target[] {
  const filter = config.source.filter;
  if (!filter) return [...targets];

  return targets.filter((t) => {
    if (filter.kinds && filter.kinds.length > 0 && !filter.kinds.includes(t.kind)) {
      return false;
    }
    if (filter.tiers && filter.tiers.length > 0 && !filter.tiers.includes(t.tier)) {
      return false;
    }
    if (
      filter.continents &&
      filter.continents.length > 0 &&
      (!t.continent || !filter.continents.includes(t.continent))
    ) {
      return false;
    }
    return true;
  });
}

export function createRoundPlan(
  config: RoundConfig,
  targets: readonly Target[],
  seed: string,
  roundId?: string,
): RoundPlan {
  const eligible = filterTargets(targets, config);
  if (eligible.length < config.questionCount) {
    throw new Error(
      `Not enough targets for round "${config.id}": required ${config.questionCount}, got ${eligible.length}`,
    );
  }

  // Стабильная сортировка по id перед перемешиванием для 100% детерминизма
  const sorted = [...eligible].sort((a, b) => a.id.localeCompare(b.id));
  const ordered = config.order === 'random' ? deterministicShuffle(sorted, seed) : sorted;
  const selected = ordered.slice(0, config.questionCount);

  const questions: Question[] = selected.map((target, index) => ({
    index,
    targetId: target.id,
    prompt: target.name,
    hint: questionHint(target, config),
    place: target.place,
    facts: target.facts,
    point: target.point,
    timeLimitMs: config.timeLimitMs,
  }));

  return {
    roundId: roundId ?? `round-${config.id}-${hashSeed(seed).toString(16)}`,
    seed,
    configId: config.id,
    title: config.title,
    task: config.task,
    region: config.region ?? 'world',
    difficulty: config.difficulty,
    scoring: config.scoring,
    questions,
  };
}

export function scoreRound(
  plan: RoundPlan,
  answers: readonly Answer[],
  paramsOverride?: ScoringParams,
  completedAt?: string,
): RoundResult {
  const params = paramsOverride ?? plan.scoring;
  const answerByIndex = new Map<number, Answer>();
  for (const ans of answers) {
    if (!answerByIndex.has(ans.questionIndex)) {
      answerByIndex.set(ans.questionIndex, ans);
    }
  }

  const results = plan.questions.map((q) => scoreQuestion(q, answerByIndex.get(q.index), params));
  const total = results.reduce((sum, r) => sum + r.points, 0);

  return {
    roundId: plan.roundId,
    configId: plan.configId,
    seed: plan.seed,
    total,
    maxPossible: plan.questions.length * params.maxPoints,
    results,
    completedAt: completedAt ?? new Date().toISOString(),
  };
}

/**
 * Оценка ожидаемой длительности раунда в миллисекундах (для теста-инварианта).
 */
export function estimateRoundDurationMs(config: RoundConfig): number {
  const pauseMs = config.pauseBetweenQuestionsMs ?? 2000;
  return config.questionCount * (config.timeLimitMs + pauseMs);
}
