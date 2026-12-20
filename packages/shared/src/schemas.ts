// Zod-схемы для валидации конфигов раундов, датасетов целей и входных данных.

import { z } from 'zod';

export const LocalizedTextSchema = z.object({
  en: z.string().min(1, 'en text is required'),
  ru: z.string().min(1).optional(),
});

export const GeoPointSchema = z.object({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
});

export const TargetKindSchema = z.enum([
  'capital',
  'city',
  'landmark',
  'stadium',
  'birthplace',
  'battle',
]);

export const TargetTierSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);

export const MapRegionIdSchema = z.enum(['world', 'europe', 'uefa']);

export const QidSchema = z.string().regex(/^Q[1-9]\d*$/, 'expected Wikidata QID like Q649');

export const TargetSchema = z.object({
  id: z.string().min(1),
  kind: TargetKindSchema,
  name: LocalizedTextSchema,
  hint: LocalizedTextSchema.optional(),
  place: LocalizedTextSchema.optional(),
  point: GeoPointSchema,
  tier: TargetTierSchema,
  countryCode: z.string().min(2).max(3),
  countryName: LocalizedTextSchema,
  continent: z.string().optional(),
  qid: QidSchema.optional(),
  sitelinks: z.number().int().nonnegative().optional(),
});

export const ScoringParamsSchema = z
  .object({
    maxPoints: z.number().int().positive(),
    perfectRadiusKm: z.number().nonnegative(),
    zeroRadiusKm: z.number().positive(),
    k: z.number().positive(),
    minTimeFactor: z.number().min(0).max(1),
  })
  .refine((s) => s.zeroRadiusKm > s.perfectRadiusKm, {
    message: 'zeroRadiusKm must be strictly greater than perfectRadiusKm',
  });

export const DifficultySchema = z.enum(['easy', 'normal', 'hard']);

export const RoundConfigSchema = z.object({
  id: z.string().min(1),
  title: LocalizedTextSchema,
  description: LocalizedTextSchema.optional(),
  task: LocalizedTextSchema.optional(),
  region: MapRegionIdSchema.optional(),
  difficulty: DifficultySchema,
  source: z.object({
    dataset: z.string().min(1),
    filter: z
      .object({
        kinds: z.array(TargetKindSchema).optional(),
        tiers: z.array(TargetTierSchema).optional(),
        continents: z.array(z.string()).optional(),
      })
      .optional(),
  }),
  questionCount: z.number().int().min(1).max(100),
  timeLimitMs: z.number().int().min(1000).max(60000),
  pauseBetweenQuestionsMs: z.number().int().min(0).max(15000).optional(),
  order: z.enum(['random', 'fixed']),
  scoring: ScoringParamsSchema,
});

export const AnswerSchema = z.object({
  questionIndex: z.number().int().nonnegative(),
  tap: GeoPointSchema.nullable(),
  elapsedMs: z.number().nonnegative(),
});
