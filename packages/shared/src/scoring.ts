// Расчёт очков по формуле из AGENTS.md (раздел 4).
// d = haversine(tap, target) в км
// distS = 1, если d <= perfectRadiusKm
//       = 1 - ln(1 + (d - perfectRadiusKm)/k) / ln(1 + (zeroRadiusKm - perfectRadiusKm)/k), иначе; clamp [0,1]
// timeS = 1 - (1 - minTimeFactor) * elapsedMs / timeLimitMs (линейно), clamp [minTimeFactor, 1]
// points = round(maxPoints * distS * timeS); нет ответа → 0

import { clamp, haversineKm, isValidGeoPoint } from './geo.js';
import type { Answer, GeoPoint, Question, QuestionResult, ScoringParams } from './types.js';

export const DEFAULT_SCORING_PARAMS: ScoringParams = {
  maxPoints: 1000,
  perfectRadiusKm: 150,
  zeroRadiusKm: 5000,
  k: 300,
  minTimeFactor: 0.5,
};

export function computeDistanceScore(distanceKm: number, params: ScoringParams): number {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) return 0;
  if (distanceKm <= params.perfectRadiusKm) return 1;
  if (distanceKm >= params.zeroRadiusKm) return 0;

  const numerator = Math.log(1 + (distanceKm - params.perfectRadiusKm) / params.k);
  const denominator = Math.log(1 + (params.zeroRadiusKm - params.perfectRadiusKm) / params.k);
  if (denominator <= 0) return 0;

  return clamp(1 - numerator / denominator, 0, 1);
}

export function computeTimeScore(
  elapsedMs: number,
  timeLimitMs: number,
  params: ScoringParams,
): number {
  if (timeLimitMs <= 0) return params.minTimeFactor;
  const clampedElapsed = clamp(elapsedMs, 0, timeLimitMs);
  const raw = 1 - ((1 - params.minTimeFactor) * clampedElapsed) / timeLimitMs;
  return clamp(raw, params.minTimeFactor, 1);
}

export function scoreAnswer(
  targetPoint: GeoPoint,
  tap: GeoPoint | null,
  elapsedMs: number,
  timeLimitMs: number,
  params: ScoringParams,
): { distanceKm: number | null; distScore: number; timeScore: number; points: number } {
  if (!isValidGeoPoint(tap)) {
    return {
      distanceKm: null,
      distScore: 0,
      timeScore: 0,
      points: 0,
    };
  }

  const distanceKm = haversineKm(tap, targetPoint);
  const distScore = computeDistanceScore(distanceKm, params);
  const timeScore = computeTimeScore(elapsedMs, timeLimitMs, params);
  const points = Math.round(params.maxPoints * distScore * timeScore);

  return {
    distanceKm,
    distScore,
    timeScore,
    points,
  };
}

export function scoreQuestion(
  question: Question,
  answer: Answer | undefined,
  params: ScoringParams,
): QuestionResult {
  const tap = answer?.tap ?? null;
  const elapsedMs = clamp(answer?.elapsedMs ?? question.timeLimitMs, 0, question.timeLimitMs);
  const scored = scoreAnswer(question.point, tap, elapsedMs, question.timeLimitMs, params);

  return {
    questionIndex: question.index,
    targetId: question.targetId,
    prompt: question.prompt,
    hint: question.hint,
    place: question.place,
    facts: question.facts,
    targetPoint: question.point,
    tap: isValidGeoPoint(tap) ? tap : null,
    elapsedMs,
    distanceKm: scored.distanceKm,
    distScore: scored.distScore,
    timeScore: scored.timeScore,
    points: scored.points,
  };
}
