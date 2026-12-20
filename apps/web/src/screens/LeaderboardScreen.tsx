// Экран таблицы лидеров (LeaderboardScreen, D22):
// фильтрация по теме раунда и по сложности, колонки темы, сложности,
// процента от максимума и очков.

import { roundConfigs, type I18nDictionary } from '@geo/content';
import {
  computeScorePercentage,
  localize,
  type Difficulty,
  type LeaderboardEntry,
  type Locale,
} from '@geo/shared';
import { useEffect, useState } from 'react';
import { formatText } from '../i18n-format.js';
import { localGameClient } from '../services/local-game-client.js';

export interface LeaderboardScreenProps {
  dict: I18nDictionary;
  locale?: Locale;
  playerId: string;
  onBackToMenu: () => void;
}

type DifficultyFilter = 'all' | Difficulty;
type ThemeFilter = 'all' | string;

function getDifficultyLabel(dict: I18nDictionary, difficulty: Difficulty): string {
  if (difficulty === 'easy') return dict.chooseTheme.difficultyEasy;
  if (difficulty === 'hard') return dict.chooseTheme.difficultyHard;
  return dict.chooseTheme.difficultyNormal;
}

function getThemeLabel(configId: string, locale: Locale): string {
  const found = roundConfigs.find((c) => c.id === configId);
  return found ? localize(found.title, locale) : configId;
}

export function LeaderboardScreen({
  dict,
  locale = 'en',
  playerId,
  onBackToMenu,
}: LeaderboardScreenProps) {
  const [themeFilter, setThemeFilter] = useState<ThemeFilter>('all');
  const [difficultyFilter, setDifficultyFilter] = useState<DifficultyFilter>('all');
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);

  useEffect(() => {
    let active = true;
    const filter = {
      configId: themeFilter === 'all' ? undefined : themeFilter,
      difficulty: difficultyFilter === 'all' ? undefined : difficultyFilter,
    };
    void localGameClient.leaderboard(filter).then((loaded) => {
      if (active) {
        setEntries(loaded);
      }
    });
    return () => {
      active = false;
    };
  }, [themeFilter, difficultyFilter]);

  const themeButtons: Array<{ id: ThemeFilter; label: string; testId: string }> = [
    { id: 'all', label: dict.leaderboard.filterAll, testId: 'lb-theme-all' },
    ...roundConfigs.map((cfg) => ({
      id: cfg.id,
      label: localize(cfg.title, locale),
      testId: `lb-theme-${cfg.id}`,
    })),
  ];

  const difficultyButtons: Array<{ id: DifficultyFilter; label: string; testId: string }> = [
    { id: 'all', label: dict.leaderboard.filterAll, testId: 'lb-filter-all' },
    { id: 'easy', label: dict.chooseTheme.difficultyEasy, testId: 'lb-filter-easy' },
    {
      id: 'normal',
      label: dict.chooseTheme.difficultyNormal,
      testId: 'lb-filter-normal',
    },
    { id: 'hard', label: dict.chooseTheme.difficultyHard, testId: 'lb-filter-hard' },
  ];

  return (
    <main data-testid="screen-leaderboard" className="screen-container">
      <header className="section-header">
        <h1 className="section-title">{dict.leaderboard.title}</h1>
        <button
          type="button"
          data-testid="btn-back-menu"
          className="btn btn-sm"
          onClick={onBackToMenu}
        >
          {dict.leaderboard.backToMenu}
        </button>
      </header>

      <div className="leaderboard-filters-bar">
        <div className="filter-group">
          <span className="settings-label">{dict.leaderboard.filterByTheme}:</span>
          <div className="chip-row">
            {themeButtons.map((btn) => (
              <button
                key={btn.id}
                type="button"
                data-testid={btn.testId}
                className={`btn btn-sm ${themeFilter === btn.id ? 'btn-active' : ''}`}
                onClick={() => setThemeFilter(btn.id)}
              >
                {btn.label}
              </button>
            ))}
          </div>
        </div>

        <div className="filter-group">
          <span className="settings-label">{dict.leaderboard.filterByDifficulty}:</span>
          <div className="chip-row">
            {difficultyButtons.map((btn) => (
              <button
                key={btn.id}
                type="button"
                data-testid={btn.testId}
                className={`btn btn-sm ${difficultyFilter === btn.id ? 'btn-active' : ''}`}
                onClick={() => setDifficultyFilter(btn.id)}
              >
                {btn.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {entries.length === 0 ? (
        <div
          data-testid="leaderboard-empty"
          className="card"
          style={{ textAlign: 'center', padding: '24px' }}
        >
          {dict.leaderboard.emptyState}
        </div>
      ) : (
        <div className="card" style={{ padding: '8px', overflowX: 'auto' }}>
          <table data-testid="leaderboard-table" className="leaderboard-table">
            <thead>
              <tr>
                <th>{dict.leaderboard.colRank}</th>
                <th>{dict.leaderboard.colPlayer}</th>
                <th>{dict.leaderboard.colTheme}</th>
                <th>{dict.leaderboard.colDifficulty}</th>
                <th>{dict.leaderboard.colPercent}</th>
                <th>{dict.leaderboard.colScore}</th>
                <th>{dict.leaderboard.colAvgKm}</th>
                <th>{dict.leaderboard.colAvgTime}</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry, idx) => {
                const pct = computeScorePercentage(entry.total, entry.maxPossible);
                const isSelf = entry.playerId === playerId;
                return (
                  <tr
                    key={entry.id}
                    data-testid={`lb-row-${idx}`}
                    className={isSelf ? 'is-self' : undefined}
                    data-self={isSelf ? 'true' : undefined}
                  >
                    <td style={{ fontWeight: 700 }}>{idx + 1}</td>
                    <td>
                      {entry.nickname}
                      {isSelf ? (
                        <span className="leaderboard-you-badge">{dict.leaderboard.youBadge}</span>
                      ) : null}
                    </td>
                    <td>{getThemeLabel(entry.configId, locale)}</td>
                    <td>{getDifficultyLabel(dict, entry.difficulty)}</td>
                    <td
                      data-testid={`lb-row-percent-${idx}`}
                      style={{ fontWeight: 700, color: 'var(--accent-secondary)' }}
                    >
                      {pct}%
                    </td>
                    <td
                      data-testid={`lb-row-score-${idx}`}
                      style={{ fontWeight: 700, color: 'var(--accent-primary)' }}
                    >
                      {entry.total}
                    </td>
                    <td>
                      {formatText(dict.game.distanceKm, { km: entry.avgDistanceKm })}
                    </td>
                    <td>
                      {formatText(dict.game.elapsedTime, {
                        sec: (entry.avgElapsedMs / 1000).toFixed(1),
                      })}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
