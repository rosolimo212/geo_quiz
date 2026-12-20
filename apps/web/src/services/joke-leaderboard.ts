// Шуточные записи локального лидерборда (D44): исполнители, 3 результата на тему и сложность.

import { roundConfigs } from '@geo/content';
import {
  DIFFICULTY_SCORE_MULTIPLIER,
  createSeededRng,
  type Difficulty,
  type LeaderboardEntry,
  type Locale,
} from '@geo/shared';

export const JOKE_PLAYER_PREFIX = 'seed-performer-';

const PERFORMERS: ReadonlyArray<{ en: string; ru: string }> = [
  { en: 'Elvis Presley', ru: 'Элвис Пресли' },
  { en: 'Celine Dion', ru: 'Селин Дион' },
  { en: 'Taylor Swift', ru: 'Тейлор Свифт' },
  { en: 'Freddie Mercury', ru: 'Фредди Меркьюри' },
  { en: 'Madonna', ru: 'Мадонна' },
  { en: 'Beyoncé', ru: 'Бейонсе' },
  { en: 'Michael Jackson', ru: 'Майкл Джексон' },
  { en: 'Adele', ru: 'Адель' },
  { en: 'David Bowie', ru: 'Дэвид Боуи' },
  { en: 'Whitney Houston', ru: 'Уитни Хьюстон' },
  { en: 'Elton John', ru: 'Элтон Джон' },
  { en: 'Shakira', ru: 'Шакира' },
];

const DIFFICULTIES: readonly Difficulty[] = ['easy', 'normal', 'hard'];
const RESULTS_PER_MODE = 3;
const QUESTION_COUNT = 12;
const BASE_MAX_POINTS = 1000;

export function isJokeLeaderboardEntry(entry: Pick<LeaderboardEntry, 'playerId'>): boolean {
  return entry.playerId.startsWith(JOKE_PLAYER_PREFIX);
}

function maxPossibleFor(difficulty: Difficulty): number {
  return QUESTION_COUNT * Math.round(BASE_MAX_POINTS * DIFFICULTY_SCORE_MULTIPLIER[difficulty]);
}

export function localizeJokeNickname(nickname: string, locale: Locale): string {
  const found = PERFORMERS.find((performer) => performer.en === nickname || performer.ru === nickname);
  return found ? found[locale] : nickname;
}

export function buildJokeLeaderboardEntries(locale: Locale = 'en'): LeaderboardEntry[] {
  const rng = createSeededRng('joke-leaderboard-v1');
  const entries: LeaderboardEntry[] = [];
  let nameIndex = 0;

  for (const config of roundConfigs) {
    for (const difficulty of DIFFICULTIES) {
      const maxPossible = maxPossibleFor(difficulty);
      for (let slot = 0; slot < RESULTS_PER_MODE; slot++) {
        const pct = 30 + Math.floor(rng() * 21);
        const performer = PERFORMERS[nameIndex % PERFORMERS.length]!;
        const nickname = performer[locale] ?? performer.en;
        nameIndex += 1;
        const id = `${config.id}-${difficulty}-${slot}`;
        entries.push({
          id: `seed-lb-${id}`,
          roundId: `seed-round-${id}`,
          playerId: `${JOKE_PLAYER_PREFIX}${id}`,
          nickname,
          configId: config.id,
          difficulty,
          total: Math.round((maxPossible * pct) / 100),
          maxPossible,
          avgDistanceKm: 400 + Math.round(rng() * 1800),
          avgElapsedMs: 2500 + Math.round(rng() * 3500),
          completedAt: new Date(Date.UTC(2026, 0, 1 + entries.length)).toISOString(),
          isLocal: true,
        });
      }
    }
  }

  return entries;
}
