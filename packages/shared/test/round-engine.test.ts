import { describe, expect, it } from 'vitest';
import {
  createRoundPlan,
  deterministicShuffle,
  estimateRoundDurationMs,
  filterTargets,
  scoreRound,
} from '../src/round-engine.js';
import {
  AnswerSchema,
  RoundConfigSchema,
  ScoringParamsSchema,
  TargetSchema,
} from '../src/schemas.js';
import { DEFAULT_SCORING_PARAMS } from '../src/scoring.js';
import type { Answer, RoundConfig, Target } from '../src/types.js';

function makeSampleTargets(count = 20): Target[] {
  const continents = ['Europe', 'Asia', 'Africa', 'North America', 'South America'];
  const kinds: Target['kind'][] = ['capital', 'city', 'landmark'];
  const tiers: Target['tier'][] = [1, 2, 3];

  return Array.from({ length: count }, (_, idx) => {
    const num = idx + 1;
    const code = `C${String(num).padStart(2, '0')}`;
    return {
      id: `target-${String(num).padStart(2, '0')}`,
      kind: kinds[idx % kinds.length]!,
      name: { en: `City ${num}`, ru: `Город ${num}` },
      point: {
        lat: -60 + (idx * 6) % 120,
        lon: -150 + (idx * 15) % 300,
      },
      tier: tiers[idx % tiers.length]!,
      countryCode: code.slice(0, 3),
      countryName: { en: `Country ${num}`, ru: `Страна ${num}` },
      continent: continents[idx % continents.length]!,
    };
  });
}

const baseConfig: RoundConfig = {
  id: 'capitals-mvp',
  title: { en: 'World Capitals', ru: 'Столицы мира' },
  difficulty: 'normal',
  source: {
    dataset: 'capitals',
  },
  questionCount: 12,
  timeLimitMs: 7000,
  pauseBetweenQuestionsMs: 2000,
  order: 'random',
  scoring: DEFAULT_SCORING_PARAMS,
};

describe('RoundEngine: детерминизм и отсутствие повторов', () => {
  const targets = makeSampleTargets(30);

  it('одинаковый seed всегда выдаёт идентичный список и порядок вопросов', () => {
    // Подаём цели в разном исходном порядке, чтобы убедиться, что внутренняя сортировка по id гарантирует детерминизм
    const reversedTargets = [...targets].reverse();

    const plan1 = createRoundPlan(baseConfig, targets, 'seed-alpha-42');
    const plan2 = createRoundPlan(baseConfig, reversedTargets, 'seed-alpha-42');

    expect(plan1.roundId).toBe(plan2.roundId);
    expect(plan1.questions).toEqual(plan2.questions);
    expect(plan1.questions).toHaveLength(12);
  });

  it('разные seed выдают разный порядок вопросов', () => {
    const planA = createRoundPlan(baseConfig, targets, 'seed-one');
    const planB = createRoundPlan(baseConfig, targets, 'seed-two');

    const idsA = planA.questions.map((q) => q.targetId);
    const idsB = planB.questions.map((q) => q.targetId);

    expect(idsA).not.toEqual(idsB);
  });

  it('в раунде из 12 вопросов все 12 targetId уникальны (без повторов)', () => {
    for (const seed of ['s1', 's2', 's3', 's4', 's5']) {
      const plan = createRoundPlan(baseConfig, targets, seed);
      const ids = plan.questions.map((q) => q.targetId);
      const uniqueIds = new Set(ids);

      expect(plan.questions).toHaveLength(12);
      expect(uniqueIds.size).toBe(12);
      plan.questions.forEach((q, idx) => {
        expect(q.index).toBe(idx);
        expect(q.timeLimitMs).toBe(baseConfig.timeLimitMs);
      });
    }
  });

  it('режим order="fixed" сохраняет отсортированный по id порядок независимо от seed', () => {
    const fixedConfig: RoundConfig = { ...baseConfig, order: 'fixed', questionCount: 5 };
    const plan1 = createRoundPlan(fixedConfig, targets, 'any-seed-1');
    const plan2 = createRoundPlan(fixedConfig, targets, 'any-seed-2');

    expect(plan1.questions.map((q) => q.targetId)).toEqual([
      'target-01',
      'target-02',
      'target-03',
      'target-04',
      'target-05',
    ]);
    expect(plan1.questions).toEqual(plan2.questions);
  });

  it('без своей подсказки страна попадает в вопрос только при countryHint !== false (D38)', () => {
    const withCountry = createRoundPlan(baseConfig, targets, 'hint-country');
    expect(withCountry.questions[0]?.hint?.en).toMatch(/^Country /);

    const noCountry = createRoundPlan({ ...baseConfig, countryHint: false }, targets, 'hint-country');
    expect(noCountry.questions.every((q) => q.hint === undefined)).toBe(true);
  });

  it('при countryHint === false из своей подсказки убирается страна, город остаётся (D40)', () => {
    const cityTargets: Target[] = [
      {
        ...targets[0]!,
        hint: { en: 'Athens, Country 1', ru: 'Афины, Страна 1' },
        countryName: { en: 'Country 1', ru: 'Страна 1' },
      },
      {
        ...targets[1]!,
        hint: { en: 'Country 2', ru: 'Страна 2' },
        countryName: { en: 'Country 2', ru: 'Страна 2' },
      },
    ];
    const plan = createRoundPlan(
      { ...baseConfig, questionCount: 2, countryHint: false },
      cityTargets,
      'hint-city-only',
    );
    const athens = plan.questions.find((q) => q.targetId === cityTargets[0]!.id);
    const countryOnly = plan.questions.find((q) => q.targetId === cityTargets[1]!.id);
    expect(athens?.hint).toEqual({ en: 'Athens', ru: 'Афины' });
    expect(countryOnly?.hint).toBeUndefined();
  });

  it('при placeHint === false в вопросе нет ни города, ни страны (D45)', () => {
    const cityTargets: Target[] = [
      {
        ...targets[0]!,
        hint: { en: 'Athens', ru: 'Афины' },
        countryName: { en: 'Country 1', ru: 'Страна 1' },
      },
    ];
    const plan = createRoundPlan(
      { ...baseConfig, questionCount: 1, countryHint: false, placeHint: false },
      cityTargets,
      'hint-none',
    );
    expect(plan.questions[0]?.hint).toBeUndefined();
  });

  it('deterministicShuffle не мутирует исходный массив', () => {
    const original = [1, 2, 3, 4, 5, 6, 7, 8];
    const copy = [...original];
    const shuffled = deterministicShuffle(original, 'test-seed');

    expect(original).toEqual(copy);
    expect(shuffled.sort((a, b) => a - b)).toEqual(copy);
  });
});

describe('RoundEngine: фильтрация и обработка нехватки целей', () => {
  const targets = makeSampleTargets(30);

  it('фильтрует цели по kinds, tiers и continents', () => {
    const filteredByKind = filterTargets(targets, {
      ...baseConfig,
      source: { dataset: 'capitals', filter: { kinds: ['capital'] } },
    });
    expect(filteredByKind.length).toBeGreaterThan(0);
    expect(filteredByKind.every((t) => t.kind === 'capital')).toBe(true);

    const filteredByTier = filterTargets(targets, {
      ...baseConfig,
      source: { dataset: 'capitals', filter: { tiers: [1, 2] } },
    });
    expect(filteredByTier.length).toBeGreaterThan(0);
    expect(filteredByTier.every((t) => t.tier === 1 || t.tier === 2)).toBe(true);

    const filteredByContinent = filterTargets(targets, {
      ...baseConfig,
      source: { dataset: 'capitals', filter: { continents: ['Europe', 'Asia'] } },
    });
    expect(filteredByContinent.length).toBeGreaterThan(0);
    expect(
      filteredByContinent.every((t) => t.continent === 'Europe' || t.continent === 'Asia'),
    ).toBe(true);

    // Комбинированный фильтр
    const combined = filterTargets(targets, {
      ...baseConfig,
      source: {
        dataset: 'capitals',
        filter: { kinds: ['capital'], tiers: [1], continents: ['Europe'] },
      },
    });
    expect(
      combined.every((t) => t.kind === 'capital' && t.tier === 1 && t.continent === 'Europe'),
    ).toBe(true);
  });

  it('выбрасывает ошибку, если подходящих целей меньше questionCount', () => {
    const fewTargets = makeSampleTargets(5);
    expect(() => createRoundPlan(baseConfig, fewTargets, 'seed-err')).toThrowError(
      /Not enough targets for round "capitals-mvp": required 12, got 5/,
    );
  });
});

describe('RoundEngine: подсчёт результата scoreRound и длительность раунда', () => {
  const targets = makeSampleTargets(15);

  it('корректно считает сумму очков, обрабатывает пропущенные ответы и дубликаты questionIndex', () => {
    const plan = createRoundPlan({ ...baseConfig, questionCount: 4 }, targets, 'score-seed');
    const [q0, q1, q2] = plan.questions;

    const answers: Answer[] = [
      // Вопрос 0: точное попадание за 0 мс → 1000 очков
      { questionIndex: 0, tap: q0!.point, elapsedMs: 0 },
      // Дубликат для вопроса 0 с плохим ответом — должен быть проигнорирован (берётся первый)
      { questionIndex: 0, tap: { lat: 89, lon: 179 }, elapsedMs: 7000 },
      // Вопрос 1: точное попадание на половине времени (3500 мс) → 750 очков
      { questionIndex: 1, tap: q1!.point, elapsedMs: 3500 },
      // Вопрос 2: таймаут (tap = null) → 0 очков
      { questionIndex: 2, tap: null, elapsedMs: 7000 },
      // Вопрос 3: ответ вообще не передан в массиве → 0 очков
    ];

    const result = scoreRound(plan, answers, undefined, '2026-12-20T12:00:00.000Z');

    expect(result.roundId).toBe(plan.roundId);
    expect(result.configId).toBe(plan.configId);
    expect(result.seed).toBe('score-seed');
    expect(result.maxPossible).toBe(4000);
    expect(result.completedAt).toBe('2026-12-20T12:00:00.000Z');
    expect(result.results).toHaveLength(4);

    expect(result.results[0]!.points).toBe(1000);
    expect(result.results[1]!.points).toBe(750);
    expect(result.results[2]!.points).toBe(0);
    expect(result.results[2]!.distanceKm).toBeNull();
    expect(result.results[3]!.points).toBe(0);
    expect(result.results[3]!.distanceKm).toBeNull();

    expect(result.total).toBe(1750);
  });

  it('estimateRoundDurationMs корректно считает ожидаемую длительность раунда (MVP < 7 минут)', () => {
    const durationMs = estimateRoundDurationMs(baseConfig);
    // 12 * (7000 + 2000) = 108 000 мс (1 мин 48 с)
    expect(durationMs).toBe(108_000);
    expect(durationMs).toBeLessThan(7 * 60 * 1000);

    // Проверка дефолтной паузы 2000 мс, если pauseBetweenQuestionsMs не задан
    const configWithoutPause: RoundConfig = { ...baseConfig, pauseBetweenQuestionsMs: undefined };
    expect(estimateRoundDurationMs(configWithoutPause)).toBe(108_000);
  });
});

describe('Валидация Zod-схем (ScoringParamsSchema, TargetSchema, RoundConfigSchema, AnswerSchema)', () => {
  it('ScoringParamsSchema принимает валидные параметры и отвергает zeroRadiusKm <= perfectRadiusKm', () => {
    expect(ScoringParamsSchema.safeParse(DEFAULT_SCORING_PARAMS).success).toBe(true);

    const equalRadii = {
      ...DEFAULT_SCORING_PARAMS,
      perfectRadiusKm: 1000,
      zeroRadiusKm: 1000,
    };
    const resEqual = ScoringParamsSchema.safeParse(equalRadii);
    expect(resEqual.success).toBe(false);

    const smallerZeroRadius = {
      ...DEFAULT_SCORING_PARAMS,
      perfectRadiusKm: 1500,
      zeroRadiusKm: 500,
    };
    const resSmaller = ScoringParamsSchema.safeParse(smallerZeroRadius);
    expect(resSmaller.success).toBe(false);

    const invalidTimeFactor = {
      ...DEFAULT_SCORING_PARAMS,
      minTimeFactor: 1.5,
    };
    expect(ScoringParamsSchema.safeParse(invalidTimeFactor).success).toBe(false);
  });

  it('TargetSchema проверяет обязательность name.en и диапазоны координат', () => {
    const validTarget = makeSampleTargets(1)[0]!;
    expect(TargetSchema.safeParse(validTarget).success).toBe(true);

    // Без ru-названия валидно (D16)
    const englishOnlyTarget = {
      ...validTarget,
      name: { en: 'Reykjavik' },
      countryName: { en: 'Iceland' },
    };
    expect(TargetSchema.safeParse(englishOnlyTarget).success).toBe(true);

    // Пустой en или координаты вне диапазона — ошибка
    expect(
      TargetSchema.safeParse({ ...validTarget, name: { en: '' } }).success,
    ).toBe(false);
    expect(
      TargetSchema.safeParse({ ...validTarget, point: { lat: 95, lon: 0 } }).success,
    ).toBe(false);
    expect(
      TargetSchema.safeParse({ ...validTarget, point: { lat: 0, lon: -190 } }).success,
    ).toBe(false);
  });

  it('RoundConfigSchema и AnswerSchema валидируют корректные структуры и отклоняют некорректные', () => {
    expect(RoundConfigSchema.safeParse(baseConfig).success).toBe(true);

    expect(
      RoundConfigSchema.safeParse({ ...baseConfig, questionCount: 0 }).success,
    ).toBe(false);
    expect(
      RoundConfigSchema.safeParse({ ...baseConfig, timeLimitMs: 100 }).success,
    ).toBe(false);

    expect(
      AnswerSchema.safeParse({ questionIndex: 0, tap: { lat: 10, lon: 20 }, elapsedMs: 1200 })
        .success,
    ).toBe(true);
    expect(
      AnswerSchema.safeParse({ questionIndex: 0, tap: null, elapsedMs: 7000 }).success,
    ).toBe(true);
    expect(
      AnswerSchema.safeParse({ questionIndex: -1, tap: null, elapsedMs: 100 }).success,
    ).toBe(false);
  });
});
