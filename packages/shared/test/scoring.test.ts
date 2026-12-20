import { describe, expect, it } from 'vitest';
import {
  EARTH_RADIUS_KM,
  clamp,
  haversineKm,
  isValidGeoPoint,
  toRadians,
} from '../src/geo.js';
import { localize, targetHint, targetName } from '../src/i18n.js';
import {
  DEFAULT_SCORING_PARAMS,
  computeDistanceScore,
  computeTimeScore,
  scoreAnswer,
  scoreQuestion,
} from '../src/scoring.js';
import {
  DIFFICULTY_SCORE_MULTIPLIER,
  DIFFICULTY_TIME_LIMIT_MS,
  applyDifficultyToScoring,
  computeScorePercentage,
  estimateTargetTierFromStats,
  evaluateQuestionGrade,
  evaluateRoundGrade,
} from '../src/ratings.js';
import type { GeoPoint, Question, ScoringParams } from '../src/types.js';
import goldenData from './scoring.golden.json';

/**
 * Вычисляет точку на заданном расстоянии (в км) строго на север/юг по меридиану lon=0 от (0, 0).
 */
function pointAtDistanceKmFromOrigin(distanceKm: number): GeoPoint {
  const angularRad = distanceKm / EARTH_RADIUS_KM;
  const latDeg = (angularRad * 180) / Math.PI;
  // Если расстояние больше четверти окружности Земли (~10007 км), идём по экватору
  if (Math.abs(latDeg) <= 90) {
    return { lat: latDeg, lon: 0 };
  }
  const lonDeg = (angularRad * 180) / Math.PI;
  return { lat: 0, lon: lonDeg };
}

describe('Golden-векторы расчёта очков (scoring.golden.json)', () => {
  const params: ScoringParams = goldenData.params;
  const timeLimitMs = goldenData.timeLimitMs;
  const origin: GeoPoint = { lat: 0, lon: 0 };

  it('параметры golden-файла совпадают с DEFAULT_SCORING_PARAMS', () => {
    expect(params).toEqual(DEFAULT_SCORING_PARAMS);
  });

  for (const vec of goldenData.vectors) {
    it(`вектор: ${vec.name}`, () => {
      if (vec.distanceKm === null) {
        const res = scoreAnswer(origin, null, vec.elapsedMs, timeLimitMs, params);
        expect(res.distanceKm).toBeNull();
        expect(res.distScore).toBe(vec.expected.distScore);
        expect(res.timeScore).toBe(vec.expected.timeScore);
        expect(res.points).toBe(vec.expected.points);
        return;
      }

      const distS = computeDistanceScore(vec.distanceKm, params);
      const timeS = computeTimeScore(vec.elapsedMs, timeLimitMs, params);

      expect(distS).toBeCloseTo(vec.expected.distScore, 12);
      expect(timeS).toBeCloseTo(vec.expected.timeScore, 12);
      expect(Math.round(params.maxPoints * distS * timeS)).toBe(vec.expected.points);

      // Проверяем также через полный вызов scoreAnswer с реальными гео-координатами
      const tap = pointAtDistanceKmFromOrigin(vec.distanceKm);
      const answered = scoreAnswer(origin, tap, vec.elapsedMs, timeLimitMs, params);
      expect(answered.distanceKm).not.toBeNull();
      expect(answered.distanceKm!).toBeCloseTo(vec.distanceKm, 6);
      expect(answered.distScore).toBeCloseTo(vec.expected.distScore, 9);
      expect(answered.timeScore).toBeCloseTo(vec.expected.timeScore, 12);
      expect(answered.points).toBe(vec.expected.points);
    });
  }
});

describe('Математические свойства формулы очков', () => {
  const params = DEFAULT_SCORING_PARAMS;
  const timeLimitMs = 7000;

  it('computeDistanceScore монотонно не возрастает по d от 0 до 20000 км', () => {
    let prev = computeDistanceScore(0, params);
    expect(prev).toBe(1);

    for (let d = 10; d <= 20000; d += 25) {
      const curr = computeDistanceScore(d, params);
      expect(curr).toBeLessThanOrEqual(prev);
      expect(curr).toBeGreaterThanOrEqual(0);
      expect(curr).toBeLessThanOrEqual(1);
      if (d > params.perfectRadiusKm && d <= params.zeroRadiusKm) {
        expect(curr).toBeLessThan(prev);
      }
      prev = curr;
    }
  });

  it('computeTimeScore монотонно не возрастает по t от 0 до timeLimitMs', () => {
    let prev = computeTimeScore(0, timeLimitMs, params);
    expect(prev).toBe(1);

    for (let t = 50; t <= timeLimitMs; t += 50) {
      const curr = computeTimeScore(t, timeLimitMs, params);
      expect(curr).toBeLessThan(prev);
      expect(curr).toBeGreaterThanOrEqual(params.minTimeFactor);
      expect(curr).toBeLessThanOrEqual(1);
      prev = curr;
    }
    expect(prev).toBeCloseTo(params.minTimeFactor, 12);
  });

  it('очки всегда лежат в границах [0, maxPoints] при любых входных данных (экстремальные, отрицательные, NaN, превышающие лимит)', () => {
    const weirdDistances = [-1000, -1, 0, 75, 150, 150.0001, 2500, 5000, 50000, Infinity, -Infinity, NaN];
    const weirdTimes = [-5000, -1, 0, 3500, 7000, 15000, 999999, Infinity, -Infinity, NaN];

    for (const d of weirdDistances) {
      const ds = computeDistanceScore(d, params);
      expect(Number.isFinite(ds)).toBe(true);
      expect(ds).toBeGreaterThanOrEqual(0);
      expect(ds).toBeLessThanOrEqual(1);
    }

    for (const t of weirdTimes) {
      const ts = computeTimeScore(t, timeLimitMs, params);
      expect(Number.isFinite(ts)).toBe(true);
      expect(ts).toBeGreaterThanOrEqual(params.minTimeFactor);
      expect(ts).toBeLessThanOrEqual(1);
    }

    const origin: GeoPoint = { lat: 0, lon: 0 };
    const candidateTaps: Array<GeoPoint | null> = [
      null,
      { lat: 0, lon: 0 },
      { lat: 90, lon: 180 },
      { lat: -90, lon: -180 },
      { lat: 45, lon: -75 },
      { lat: NaN, lon: 10 },
      { lat: 100, lon: 0 }, // невалидная широта
      { lat: 0, lon: 200 }, // невалидная долгота
    ];

    for (const tap of candidateTaps) {
      for (const t of weirdTimes) {
        const res = scoreAnswer(origin, tap, t, timeLimitMs, params);
        expect(Number.isInteger(res.points)).toBe(true);
        expect(res.points).toBeGreaterThanOrEqual(0);
        expect(res.points).toBeLessThanOrEqual(params.maxPoints);
      }
    }
  });

  it('scoreQuestion корректно обрабатывает пропущенный ответ и выход за timeLimitMs', () => {
    const question: Question = {
      index: 0,
      targetId: 'cap-fr',
      prompt: { en: 'Paris', ru: 'Париж' },
      hint: { en: 'France', ru: 'Франция' },
      point: { lat: 48.8566, lon: 2.3522 },
      timeLimitMs: 7000,
    };

    const missing = scoreQuestion(question, undefined, params);
    expect(missing.points).toBe(0);
    expect(missing.distanceKm).toBeNull();
    expect(missing.tap).toBeNull();
    expect(missing.elapsedMs).toBe(7000);

    const lateExact = scoreQuestion(
      question,
      { questionIndex: 0, tap: { lat: 48.8566, lon: 2.3522 }, elapsedMs: 99999 },
      params,
    );
    expect(lateExact.elapsedMs).toBe(7000);
    expect(lateExact.timeScore).toBe(params.minTimeFactor);
    expect(lateExact.points).toBe(500);
  });
});

describe('Гео-утилиты и haversineKm', () => {
  const moscow: GeoPoint = { lat: 55.7558, lon: 37.6173 };
  const paris: GeoPoint = { lat: 48.8566, lon: 2.3522 };
  const london: GeoPoint = { lat: 51.5074, lon: -0.1278 };
  const newYork: GeoPoint = { lat: 40.7128, lon: -74.006 };
  const tokyo: GeoPoint = { lat: 35.6762, lon: 139.6503 };
  const sydney: GeoPoint = { lat: -33.8688, lon: 151.2093 };

  it('расстояние точки до самой себя равно 0', () => {
    for (const p of [moscow, paris, london, newYork, tokyo, sydney, { lat: 0, lon: 0 }]) {
      expect(haversineKm(p, p)).toBe(0);
    }
  });

  it('симметричность d(A, B) === d(B, A) и неравенство треугольника', () => {
    const pairs: Array<[GeoPoint, GeoPoint]> = [
      [moscow, paris],
      [london, newYork],
      [tokyo, sydney],
      [paris, newYork],
    ];
    for (const [a, b] of pairs) {
      expect(haversineKm(a, b)).toBeCloseTo(haversineKm(b, a), 10);
    }

    // Неравенство треугольника: d(Moscow, NewYork) <= d(Moscow, London) + d(London, NewYork)
    const dMN = haversineKm(moscow, newYork);
    const dML = haversineKm(moscow, london);
    const dLN = haversineKm(london, newYork);
    expect(dMN).toBeLessThanOrEqual(dML + dLN);
  });

  it('известные эталонные расстояния между мировыми столицами и на экваторе', () => {
    // Москва — Париж ~ 2485–2495 км
    const dMoscowParis = haversineKm(moscow, paris);
    expect(dMoscowParis).toBeGreaterThanOrEqual(2480);
    expect(dMoscowParis).toBeLessThanOrEqual(2495);

    // Лондон — Нью-Йорк ~ 5570 км
    const dLondonNY = haversineKm(london, newYork);
    expect(dLondonNY).toBeGreaterThanOrEqual(5560);
    expect(dLondonNY).toBeLessThanOrEqual(5580);

    // 1 градус по экватору ≈ 111.195 км
    const dEquator1Deg = haversineKm({ lat: 0, lon: 0 }, { lat: 0, lon: 1 });
    expect(dEquator1Deg).toBeCloseTo(111.195, 2);

    // Антиподы (полуокружность Земли ≈ pi * R ≈ 20015.1 км)
    const dAntipodes = haversineKm({ lat: 0, lon: 0 }, { lat: 0, lon: 180 });
    expect(dAntipodes).toBeCloseTo(Math.PI * EARTH_RADIUS_KM, 4);
  });

  it('вспомогательные функции toRadians, clamp, isValidGeoPoint, i18n', () => {
    expect(toRadians(180)).toBeCloseTo(Math.PI, 12);
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-5, 0, 10)).toBe(0);
    expect(clamp(15, 0, 10)).toBe(10);
    expect(clamp(NaN, 0, 10)).toBe(0);

    expect(isValidGeoPoint({ lat: 0, lon: 0 })).toBe(true);
    expect(isValidGeoPoint({ lat: -90, lon: 180 })).toBe(true);
    expect(isValidGeoPoint({ lat: 91, lon: 0 })).toBe(false);
    expect(isValidGeoPoint({ lat: 0, lon: -181 })).toBe(false);
    expect(isValidGeoPoint(null)).toBe(false);

    expect(localize({ en: 'London', ru: 'Лондон' }, 'ru')).toBe('Лондон');
    expect(localize({ en: 'London' }, 'ru')).toBe('London');
    expect(targetName({ name: { en: 'Oslo' } }, 'ru')).toBe('Oslo');
    expect(targetHint({ countryName: { en: 'Norway', ru: 'Норвегия' } }, 'ru')).toBe('Норвегия');
  });

  it('оценка ответа на вопрос (evaluateQuestionGrade) и раунда (evaluateRoundGrade) и динамический tier (D18)', () => {
    expect(evaluateQuestionGrade(null)).toBe('timeout');
    expect(evaluateQuestionGrade(80)).toBe('perfect');
    expect(evaluateQuestionGrade(320)).toBe('excellent');
    expect(evaluateQuestionGrade(1100)).toBe('good');
    expect(evaluateQuestionGrade(2800)).toBe('fair');
    expect(evaluateQuestionGrade(4900)).toBe('poor');

    expect(evaluateRoundGrade(10500, 12000)).toBe('excellent');
    expect(evaluateRoundGrade(7200, 12000)).toBe('good');
    expect(evaluateRoundGrade(4200, 12000)).toBe('fair');
    expect(evaluateRoundGrade(1500, 12000)).toBe('poor');
    expect(evaluateRoundGrade(0, 0)).toBe('poor');

    // Задел под расчёт сложности по статистике игроков
    expect(
      estimateTargetTierFromStats({
        targetId: 'cap-fr',
        attemptsCount: 5,
        medianDistanceKm: 100,
        p25DistanceKm: 50,
        p75DistanceKm: 200,
        timeoutRate: 0.05,
      }),
    ).toBe(2);
    expect(
      estimateTargetTierFromStats({
        targetId: 'cap-fr',
        attemptsCount: 50,
        medianDistanceKm: 220,
        p25DistanceKm: 90,
        p75DistanceKm: 400,
        timeoutRate: 0.05,
      }),
    ).toBe(1);
    expect(
      estimateTargetTierFromStats({
        targetId: 'cap-tv',
        attemptsCount: 50,
        medianDistanceKm: 2100,
        p25DistanceKm: 1200,
        p75DistanceKm: 3500,
        timeoutRate: 0.4,
      }),
    ).toBe(3);

    // Проверка процента от максимума и множителей сложности (D20):
    // чем выше сложность, тем больше очков можно получить при прочих равных
    expect(computeScorePercentage(6000, 12000)).toBe(50);
    expect(computeScorePercentage(9000, 12000)).toBe(75);
    expect(computeScorePercentage(0, 0)).toBe(0);

    expect(DIFFICULTY_SCORE_MULTIPLIER.easy).toBeLessThan(DIFFICULTY_SCORE_MULTIPLIER.normal);
    expect(DIFFICULTY_SCORE_MULTIPLIER.normal).toBeLessThan(DIFFICULTY_SCORE_MULTIPLIER.hard);

    const easyScoring = applyDifficultyToScoring(DEFAULT_SCORING_PARAMS, 'easy');
    const normalScoring = applyDifficultyToScoring(DEFAULT_SCORING_PARAMS, 'normal');
    const hardScoring = applyDifficultyToScoring(DEFAULT_SCORING_PARAMS, 'hard');

    // Проверяем при одинаковом расстоянии (например ~350 км) и одинаковом времени ответа (1500 мс)
    const targetPt = { lat: 0, lon: 0 };
    const tapPt = pointAtDistanceKmFromOrigin(350);
    const sameElapsedMs = 1500;

    const easyAns = scoreAnswer(
      targetPt,
      tapPt,
      sameElapsedMs,
      DIFFICULTY_TIME_LIMIT_MS.easy,
      easyScoring,
    );
    const normalAns = scoreAnswer(
      targetPt,
      tapPt,
      sameElapsedMs,
      DIFFICULTY_TIME_LIMIT_MS.normal,
      normalScoring,
    );
    const hardAns = scoreAnswer(
      targetPt,
      tapPt,
      sameElapsedMs,
      DIFFICULTY_TIME_LIMIT_MS.hard,
      hardScoring,
    );

    expect(easyAns.points).toBeLessThan(normalAns.points);
    expect(normalAns.points).toBeLessThan(hardAns.points);
  });
});
