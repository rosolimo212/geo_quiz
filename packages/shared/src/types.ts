// Базовые типы и контракты модулей проекта geo_quiz.
// Любой модуль можно заменить по этим интерфейсам.

export type Locale = 'ru' | 'en';

export interface LocalizedText {
  en: string;
  ru?: string;
}

export interface GeoPoint {
  lat: number;
  lon: number;
}

export interface Px {
  x: number;
  y: number;
}

export type TargetKind = 'capital' | 'city' | 'landmark' | 'stadium' | 'birthplace' | 'battle';

export type TargetTier = 1 | 2 | 3;

// Регион карты: рамка, в которую вписывается проекция (см. regions.ts)
export type MapRegionId = 'world' | 'europe' | 'uefa' | 'uk' | 'usa' | 'russia';

// Типизированный факт об объекте (D34). Текст для игрока собирает UI по языку, не хранится готовым.
export type TargetFact =
  | { type: 'country'; value: LocalizedText }
  | { type: 'population'; value: number; year?: number }
  | { type: 'nativeName'; value: string; lang?: string }
  | { type: 'founded'; value: LocalizedText[] }
  | { type: 'netWorth'; usd: number; date?: string }
  | { type: 'homeTeams'; value: LocalizedText[] }
  | { type: 'capacity'; value: number }
  | { type: 'blurb'; value: LocalizedText }
  | { type: 'style'; value: LocalizedText }
  | { type: 'built'; year: number }
  | {
      type: 'battleDate';
      year: number;
      month?: number;
      day?: number;
      endYear?: number;
      endMonth?: number;
      endDay?: number;
    }
  | { type: 'belligerents'; value: LocalizedText[] }
  | { type: 'commanders'; value: LocalizedText[] }
  | { type: 'victor'; value: LocalizedText[]; indecisive?: boolean };

export interface Target {
  id: string;
  kind: TargetKind;
  // То, что показывается в вопросе (столица, достопримечательность, клуб, человек)
  name: LocalizedText;
  hint?: LocalizedText;
  // Подпись правильного ответа, если она отличается от name (стадион клуба, город рождения)
  place?: LocalizedText;
  point: GeoPoint;
  tier: TargetTier;
  countryCode: string;
  countryName: LocalizedText;
  continent?: string;
  // Wikidata QID (D25) и число языковых статей Википедии — прокси известности
  qid?: string;
  sitelinks?: number;
  facts?: TargetFact[];
}

export interface ScoringParams {
  maxPoints: number;
  perfectRadiusKm: number;
  zeroRadiusKm: number;
  k: number;
  minTimeFactor: number;
}

export type Difficulty = 'easy' | 'normal' | 'hard';

export interface RoundSourceFilter {
  kinds?: TargetKind[];
  tiers?: TargetTier[];
  continents?: string[];
}

export interface RoundConfig {
  id: string;
  title: LocalizedText;
  description?: LocalizedText;
  // Текст задания над вопросом: «Find the capital», «Where was this person born?»
  task?: LocalizedText;
  region?: MapRegionId;
  difficulty: Difficulty;
  source: {
    dataset: string;
    filter?: RoundSourceFilter;
  };
  questionCount: number;
  timeLimitMs: number;
  pauseBetweenQuestionsMs?: number;
  order: 'random' | 'fixed';
  scoring: ScoringParams;
  // false — не подставлять страну, если у цели нет своей подсказки (стадионы, D38)
  countryHint?: boolean;
  // false — в вопросе нет подсказки: ни города, ни страны (достопримечательности, D45)
  placeHint?: boolean;
}

export interface Question {
  index: number;
  targetId: string;
  prompt: LocalizedText;
  hint?: LocalizedText;
  place?: LocalizedText;
  facts?: TargetFact[];
  point: GeoPoint;
  timeLimitMs: number;
}

export interface RoundPlan {
  roundId: string;
  seed: string;
  configId: string;
  title: LocalizedText;
  task?: LocalizedText;
  region: MapRegionId;
  difficulty: Difficulty;
  scoring: ScoringParams;
  questions: Question[];
}

export interface Answer {
  questionIndex: number;
  tap: GeoPoint | null;
  elapsedMs: number;
}

export interface QuestionResult {
  questionIndex: number;
  targetId: string;
  prompt: LocalizedText;
  hint?: LocalizedText;
  place?: LocalizedText;
  facts?: TargetFact[];
  targetPoint: GeoPoint;
  tap: GeoPoint | null;
  elapsedMs: number;
  distanceKm: number | null;
  distScore: number;
  timeScore: number;
  points: number;
}

export interface RoundResult {
  roundId: string;
  configId: string;
  seed: string;
  total: number;
  maxPossible: number;
  results: QuestionResult[];
  completedAt: string;
}

export type ProjectionName = 'naturalEarth1' | 'equirectangular' | 'robinson';

export type MapPaletteName = 'midnight' | 'emerald' | 'amber' | 'paper' | 'arctic';

export type ThemeMode = 'dark' | 'light';

export interface MapStyle {
  projection: ProjectionName;
  palette: MapPaletteName;
}

export interface UserSettings {
  locale: Locale;
  theme: ThemeMode;
  nickname: string;
  playerId: string;
  mapStyle: MapStyle;
}

export interface LeaderboardEntry {
  id: string;
  roundId: string;
  playerId: string;
  nickname: string;
  configId: string;
  difficulty: Difficulty;
  total: number;
  maxPossible: number;
  avgDistanceKm: number;
  avgElapsedMs: number;
  completedAt: string;
  isLocal: boolean;
}

export interface LeaderboardFilter {
  configId?: string;
  difficulty?: Difficulty;
  limit?: number;
}

export interface TelemetryEvent {
  type:
    | 'round_started'
    | 'question_answered'
    | 'question_timeout'
    | 'round_completed'
    | 'settings_changed'
    | 'share_clicked';
  timestamp: string;
  playerId: string;
  payload: Record<string, unknown>;
}

// Контракт клиента игры (в MVP — LocalGameClient в localStorage; позже — HttpGameClient)
export interface GameClient {
  createRound(configId?: string, seed?: string, difficulty?: Difficulty): Promise<RoundPlan>;
  submitAnswers(roundId: string, answers: Answer[], nickname: string): Promise<RoundResult>;
  leaderboard(filter?: LeaderboardFilter): Promise<LeaderboardEntry[]>;
  logEvent(event: Omit<TelemetryEvent, 'timestamp'>): Promise<void>;
  getConfigs(): Promise<RoundConfig[]>;
}
