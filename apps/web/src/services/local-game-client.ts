// Клиентская реализация GameClient поверх localStorage (D14).
// Генерация раундов и подсчёт очков используют чистые функции из @geo/shared.
// Цели для каждой темы (пака, D24) приходят через внедряемую зависимость targetsFor.

import { packTargets, roundConfigs } from '@geo/content';
import {
  DIFFICULTY_TIME_LIMIT_MS,
  applyDifficultyToScoring,
  computeScorePercentage,
  createRoundPlan,
  filterTargets,
  isPointInRegion,
  scoreRound,
  type Answer,
  type Difficulty,
  type GameClient,
  type LeaderboardEntry,
  type LeaderboardFilter,
  type RoundConfig,
  type RoundPlan,
  type RoundResult,
  type Target,
  type TelemetryEvent,
} from '@geo/shared';
import {
  ACTIVE_ROUNDS_STORAGE_KEY,
  EVENTS_STORAGE_KEY,
  LEADERBOARD_STORAGE_KEY,
  loadSettings,
  resetAllLocalData,
} from './settings-store.js';
import {
  buildJokeLeaderboardEntries,
  isJokeLeaderboardEntry,
  localizeJokeNickname,
} from './joke-leaderboard.js';

const MAX_EVENTS = 500;
const MAX_ACTIVE_ROUNDS = 30;
const DEFAULT_LEADERBOARD_LIMIT = 50;
const FALLBACK_MISSED_DISTANCE_KM = 5000;

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof localStorage !== 'undefined') {
      return localStorage;
    }
  } catch {
    // Доступ к localStorage может быть заблокирован
  }
  return null;
}

function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function adaptConfigForDifficulty(base: RoundConfig, difficultyOverride?: Difficulty): RoundConfig {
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

  // 'normal' — базовый MVP-режим (все столицы, 7000 мс, 12 вопросов, x1.0 очков)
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

function isValidRoundPlan(raw: unknown): raw is RoundPlan {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  return (
    typeof obj.roundId === 'string' &&
    typeof obj.seed === 'string' &&
    typeof obj.configId === 'string' &&
    Array.isArray(obj.questions) &&
    obj.questions.length > 0 &&
    typeof obj.scoring === 'object' &&
    obj.scoring !== null
  );
}

function isValidLeaderboardEntry(raw: unknown): raw is LeaderboardEntry {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    typeof obj.roundId === 'string' &&
    typeof obj.playerId === 'string' &&
    typeof obj.nickname === 'string' &&
    typeof obj.configId === 'string' &&
    (obj.difficulty === 'easy' || obj.difficulty === 'normal' || obj.difficulty === 'hard') &&
    typeof obj.total === 'number' &&
    Number.isFinite(obj.total) &&
    typeof obj.maxPossible === 'number' &&
    Number.isFinite(obj.maxPossible) &&
    typeof obj.avgDistanceKm === 'number' &&
    Number.isFinite(obj.avgDistanceKm) &&
    typeof obj.avgElapsedMs === 'number' &&
    Number.isFinite(obj.avgElapsedMs) &&
    typeof obj.completedAt === 'string' &&
    typeof obj.isLocal === 'boolean'
  );
}

function isValidTelemetryEvent(raw: unknown): raw is TelemetryEvent {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  return (
    typeof obj.type === 'string' &&
    typeof obj.timestamp === 'string' &&
    typeof obj.playerId === 'string' &&
    typeof obj.payload === 'object' &&
    obj.payload !== null
  );
}

export type TargetsForConfig = (configId: string) => readonly Target[];

export interface LocalGameClientDeps {
  targetsFor?: TargetsForConfig;
  configs?: readonly RoundConfig[];
}

// Цели пака из @geo/content; у неизвестного пака целей нет (тема будет неактивной)
export const defaultTargetsFor: TargetsForConfig = (configId) => packTargets[configId] ?? [];

export class LocalGameClient implements GameClient {
  private readonly activeRounds = new Map<string, RoundPlan>();
  private readonly targetsFor: TargetsForConfig;
  private readonly configs: readonly RoundConfig[];

  constructor(deps: LocalGameClientDeps = {}) {
    this.targetsFor = deps.targetsFor ?? defaultTargetsFor;
    this.configs = deps.configs ?? roundConfigs;
    this.hydrateActiveRounds();
  }

  getConfig(configId: string): RoundConfig {
    const found = this.configs.find((c) => c.id === configId);
    if (!found) {
      throw new Error(`Unknown round config id: "${configId}"`);
    }
    return found;
  }

  // Цели темы, лежащие внутри региона её карты (цель вне рамки на карте не видна)
  private regionTargets(config: RoundConfig): Target[] {
    let raw: readonly Target[] = [];
    try {
      raw = this.targetsFor(config.id) ?? [];
    } catch {
      raw = [];
    }
    return raw.filter((t) => isPointInRegion(t.point, config.region));
  }

  // Сколько целей доступно для темы на выбранной сложности (после фильтров тира)
  countEligibleTargets(configId: string, difficulty?: Difficulty): number {
    const base = this.configs.find((c) => c.id === configId);
    if (!base) return 0;
    const effective = adaptConfigForDifficulty(base, difficulty);
    return filterTargets(this.regionTargets(base), effective).length;
  }

  // Тему можно играть, только если целей хватает на полный раунд
  canCreateRound(configId: string, difficulty?: Difficulty): boolean {
    const base = this.configs.find((c) => c.id === configId);
    if (!base) return false;
    return this.countEligibleTargets(configId, difficulty) >= base.questionCount;
  }

  playableConfigs(difficulty?: Difficulty): RoundConfig[] {
    return this.configs.filter((c) => this.canCreateRound(c.id, difficulty));
  }

  private hydrateActiveRounds(): void {
    const storage = getStorage();
    if (!storage) return;
    try {
      const raw = storage.getItem(ACTIVE_ROUNDS_STORAGE_KEY);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      for (const item of parsed) {
        if (isValidRoundPlan(item)) {
          this.activeRounds.set(item.roundId, item);
        }
      }
    } catch {
      // Битый JSON в хранилище активных раундов игнорируем
    }
  }

  private persistActiveRounds(): void {
    const storage = getStorage();
    if (!storage) return;
    try {
      const entries = Array.from(this.activeRounds.values()).slice(-MAX_ACTIVE_ROUNDS);
      storage.setItem(ACTIVE_ROUNDS_STORAGE_KEY, JSON.stringify(entries));
    } catch {
      // Игнорируем ошибки записи
    }
  }

  private findRoundPlan(roundId: string): RoundPlan | undefined {
    const inMemory = this.activeRounds.get(roundId);
    if (inMemory) return inMemory;

    this.hydrateActiveRounds();
    return this.activeRounds.get(roundId);
  }

  async createRound(
    configId = 'capitals',
    seed?: string,
    difficultyOverride?: Difficulty,
  ): Promise<RoundPlan> {
    const baseConfig = this.getConfig(configId);
    const effectiveConfig = adaptConfigForDifficulty(baseConfig, difficultyOverride);
    const effectiveSeed =
      seed && seed.trim().length > 0
        ? seed.trim()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

    const roundId = generateId(`round-${effectiveConfig.id}`);
    const plan = createRoundPlan(
      effectiveConfig,
      this.regionTargets(baseConfig),
      effectiveSeed,
      roundId,
    );

    this.activeRounds.set(plan.roundId, plan);
    this.persistActiveRounds();

    const settings = loadSettings();
    await this.logEvent({
      type: 'round_started',
      playerId: settings.playerId,
      payload: {
        roundId: plan.roundId,
        configId: plan.configId,
        difficulty: plan.difficulty,
        seed: plan.seed,
        questionCount: plan.questions.length,
        timeLimitMs: effectiveConfig.timeLimitMs,
      },
    });

    return plan;
  }

  async submitAnswers(
    roundId: string,
    answers: Answer[],
    nickname: string,
  ): Promise<RoundResult> {
    const plan = this.findRoundPlan(roundId);
    if (!plan) {
      throw new Error(`Round plan not found for roundId: "${roundId}"`);
    }

    const result = scoreRound(plan, answers);
    const settings = loadSettings();
    const cleanNickname = nickname.trim().length > 0 ? nickname.trim() : settings.nickname;

    const answeredDistances = result.results
      .map((r) => r.distanceKm)
      .filter((d): d is number => typeof d === 'number' && Number.isFinite(d));

    const avgDistanceKm =
      answeredDistances.length > 0
        ? Math.round(
            answeredDistances.reduce((sum, d) => sum + d, 0) / answeredDistances.length,
          )
        : FALLBACK_MISSED_DISTANCE_KM;

    const avgElapsedMs =
      result.results.length > 0
        ? Math.round(
            result.results.reduce((sum, r) => sum + r.elapsedMs, 0) / result.results.length,
          )
        : 0;

    const entry: LeaderboardEntry = {
      id: generateId('lb'),
      roundId: plan.roundId,
      playerId: settings.playerId,
      nickname: cleanNickname,
      configId: plan.configId,
      difficulty: plan.difficulty,
      total: result.total,
      maxPossible: result.maxPossible,
      avgDistanceKm,
      avgElapsedMs,
      completedAt: result.completedAt,
      isLocal: true,
    };

    this.appendLeaderboardEntry(entry);

    await this.logEvent({
      type: 'round_completed',
      playerId: settings.playerId,
      payload: {
        roundId: plan.roundId,
        configId: plan.configId,
        difficulty: plan.difficulty,
        total: result.total,
        maxPossible: result.maxPossible,
        avgDistanceKm,
        avgElapsedMs,
      },
    });

    return result;
  }

  private readLeaderboardEntries(): LeaderboardEntry[] {
    const storage = getStorage();
    if (!storage) return [];
    try {
      const raw = storage.getItem(LEADERBOARD_STORAGE_KEY);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(isValidLeaderboardEntry);
    } catch {
      return [];
    }
  }

  private ensureJokeLeaderboard(): LeaderboardEntry[] {
    const existing = this.readLeaderboardEntries();
    if (existing.some(isJokeLeaderboardEntry)) return existing;
    const next = [...buildJokeLeaderboardEntries(loadSettings().locale), ...existing];
    const storage = getStorage();
    if (storage) {
      try {
        storage.setItem(LEADERBOARD_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Игнорируем ошибки записи
      }
    }
    return next;
  }

  private appendLeaderboardEntry(entry: LeaderboardEntry): void {
    const storage = getStorage();
    if (!storage) return;
    try {
      const existing = this.readLeaderboardEntries().filter((e) => e.roundId !== entry.roundId);
      existing.push(entry);
      storage.setItem(LEADERBOARD_STORAGE_KEY, JSON.stringify(existing));
    } catch {
      // Игнорируем ошибки записи
    }
  }

  async leaderboard(filter?: LeaderboardFilter): Promise<LeaderboardEntry[]> {
    const entries = this.ensureJokeLeaderboard();

    const locale = loadSettings().locale;
    const filtered = entries
      .filter((entry) => {
        if (filter?.configId && entry.configId !== filter.configId) {
          return false;
        }
        if (filter?.difficulty && entry.difficulty !== filter.difficulty) {
          return false;
        }
        return true;
      })
      .map((entry) =>
        isJokeLeaderboardEntry(entry)
          ? { ...entry, nickname: localizeJokeNickname(entry.nickname, locale) }
          : entry,
      );

    filtered.sort((a, b) => {
      // В общем виде (без фильтра по конкретной сложности) сортируем сначала по проценту от максимума (D22),
      // а затем по общей сумме очков, среднему расстоянию и времени ответа.
      if (!filter?.difficulty) {
        const pctA = computeScorePercentage(a.total, a.maxPossible);
        const pctB = computeScorePercentage(b.total, b.maxPossible);
        if (pctB !== pctA) return pctB - pctA;
      }
      if (b.total !== a.total) return b.total - a.total;
      if (a.avgDistanceKm !== b.avgDistanceKm) return a.avgDistanceKm - b.avgDistanceKm;
      return a.avgElapsedMs - b.avgElapsedMs;
    });

    const limit =
      filter?.limit !== undefined && filter.limit > 0
        ? filter.limit
        : DEFAULT_LEADERBOARD_LIMIT;

    return filtered.slice(0, limit);
  }

  async logEvent(event: Omit<TelemetryEvent, 'timestamp'>): Promise<void> {
    const storage = getStorage();
    if (!storage) return;

    const fullEvent: TelemetryEvent = {
      ...event,
      timestamp: new Date().toISOString(),
    };

    try {
      const existing = this.getEvents();
      const next = [...existing, fullEvent].slice(-MAX_EVENTS);
      storage.setItem(EVENTS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Игнорируем ошибки записи
    }
  }

  async getConfigs(): Promise<RoundConfig[]> {
    return [...this.configs];
  }

  getEvents(): TelemetryEvent[] {
    const storage = getStorage();
    if (!storage) return [];
    try {
      const raw = storage.getItem(EVENTS_STORAGE_KEY);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(isValidTelemetryEvent);
    } catch {
      return [];
    }
  }

  clearAll(): void {
    this.activeRounds.clear();
    resetAllLocalData();
  }
}

export const localGameClient = new LocalGameClient();
