// Цвета оценок: красный худший → жёлтый → зелёный → синий лучший (D42).

import { describe, expect, it } from 'vitest';
import { QUESTION_GRADE_TONE, ROUND_GRADE_TONE } from '../src/grade-colors.js';

describe('цвета оценок D42', () => {
  it('вопрос: timeout/poor красный, fair жёлтый, good между жёлтым и зелёным, excellent зелёный, perfect синий', () => {
    expect(QUESTION_GRADE_TONE.timeout).toBe('poor');
    expect(QUESTION_GRADE_TONE.poor).toBe('poor');
    expect(QUESTION_GRADE_TONE.fair).toBe('fair');
    expect(QUESTION_GRADE_TONE.good).toBe('good');
    expect(QUESTION_GRADE_TONE.excellent).toBe('excellent');
    expect(QUESTION_GRADE_TONE.perfect).toBe('perfect');
  });

  it('итог раунда: poor красный, fair жёлтый, good зелёный, excellent синий', () => {
    expect(ROUND_GRADE_TONE.poor).toBe('poor');
    expect(ROUND_GRADE_TONE.fair).toBe('fair');
    expect(ROUND_GRADE_TONE.good).toBe('excellent');
    expect(ROUND_GRADE_TONE.excellent).toBe('perfect');
  });
});
