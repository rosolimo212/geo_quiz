// Цвета оценок ответа и раунда (D42): красный худший → жёлтый → зелёный → синий лучший.

import type { QuestionGrade, RoundGrade } from '@geo/shared';

export type GradeTone = 'poor' | 'fair' | 'good' | 'excellent' | 'perfect';

export const QUESTION_GRADE_TONE: Record<QuestionGrade, GradeTone> = {
  timeout: 'poor',
  poor: 'poor',
  fair: 'fair',
  good: 'good',
  excellent: 'excellent',
  perfect: 'perfect',
};

export const ROUND_GRADE_TONE: Record<RoundGrade, GradeTone> = {
  poor: 'poor',
  fair: 'fair',
  good: 'excellent',
  excellent: 'perfect',
};
