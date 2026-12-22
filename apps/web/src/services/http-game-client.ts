// HTTP-клиент игры (D5, D49): сервер выдаёт раунд и пересчитывает очки.
// Если /api недоступно, тот же вызов уходит в LocalGameClient, результат помечается локальным.

import type {
  Answer,
  Difficulty,
  GameClient,
  LeaderboardEntry,
  LeaderboardFilter,
  RoundConfig,
  RoundPlan,
  RoundResult,
  TelemetryEvent,
} from '@geo/shared';
import { LocalGameClient, localGameClient } from './local-game-client.js';
import { loadSettings } from './settings-store.js';

const REQUEST_TIMEOUT_MS = 3000;

export class HttpGameClient implements GameClient {
  private readonly remoteRounds = new Set<string>();

  constructor(
    private readonly local: LocalGameClient = localGameClient,
    private readonly baseUrl = '',
  ) {}

  async createRound(
    configId = 'capitals',
    seed?: string,
    difficulty?: Difficulty,
  ): Promise<RoundPlan> {
    const settings = loadSettings();
    try {
      const plan = await this.request<RoundPlan>('/api/rounds', {
        method: 'POST',
        body: JSON.stringify({
          configId,
          difficulty,
          playerId: settings.playerId,
        }),
      });
      this.remoteRounds.add(plan.roundId);
      this.local.adoptRound(plan);
      return plan;
    } catch {
      return this.local.createRound(configId, seed, difficulty);
    }
  }

  async submitAnswers(roundId: string, answers: Answer[], nickname: string): Promise<RoundResult> {
    const settings = loadSettings();
    if (!this.remoteRounds.has(roundId)) {
      return this.local.submitAnswers(roundId, answers, nickname);
    }

    try {
      const result = await this.request<RoundResult>(`/api/rounds/${encodeURIComponent(roundId)}/answers`, {
        method: 'POST',
        body: JSON.stringify({
          playerId: settings.playerId,
          nickname,
          answers,
        }),
      });
      this.remoteRounds.delete(roundId);
      return result;
    } catch {
      // Сервер не принял ответы: считаем локально, в глобальный лидерборд это не идёт
      this.remoteRounds.delete(roundId);
      return this.local.submitAnswers(roundId, answers, nickname);
    }
  }

  async leaderboard(filter?: LeaderboardFilter): Promise<LeaderboardEntry[]> {
    const params = new URLSearchParams();
    if (filter?.configId) params.set('configId', filter.configId);
    if (filter?.difficulty) params.set('difficulty', filter.difficulty);
    if (filter?.limit) params.set('limit', String(filter.limit));
    const query = params.toString();
    try {
      return await this.request<LeaderboardEntry[]>(`/api/leaderboard${query ? `?${query}` : ''}`);
    } catch {
      return this.local.leaderboard(filter);
    }
  }

  async logEvent(event: Omit<TelemetryEvent, 'timestamp'>): Promise<void> {
    try {
      await this.request<void>('/api/events', {
        method: 'POST',
        body: JSON.stringify(event),
      });
    } catch {
      await this.local.logEvent(event);
    }
  }

  async getConfigs(): Promise<RoundConfig[]> {
    return this.local.getConfigs();
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          accept: 'application/json',
          ...(init.body ? { 'content-type': 'application/json' } : {}),
          ...init.headers,
        },
      });
      if (!response.ok) {
        throw new Error(`API ${response.status}`);
      }
      if (response.status === 204) {
        return undefined as T;
      }
      return (await response.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  }
}
