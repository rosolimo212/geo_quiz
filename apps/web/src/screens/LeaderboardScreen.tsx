// Экран таблицы лидеров (LeaderboardScreen) с фильтрацией по сложности.

import type { I18nDictionary } from '@geo/content';
import type { Difficulty, LeaderboardEntry } from '@geo/shared';
import { useEffect, useState } from 'react';
import { formatText } from '../i18n-format.js';
import { localGameClient } from '../services/local-game-client.js';

export interface LeaderboardScreenProps {
  dict: I18nDictionary;
  onBackToMenu: () => void;
}

type DifficultyFilter = 'all' | Difficulty;

export function LeaderboardScreen({ dict, onBackToMenu }: LeaderboardScreenProps) {
  const [difficultyFilter, setDifficultyFilter] = useState<DifficultyFilter>('all');
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);

  useEffect(() => {
    let active = true;
    const filter =
      difficultyFilter === 'all' ? undefined : { difficulty: difficultyFilter };
    void localGameClient.leaderboard(filter).then((loaded) => {
      if (active) {
        setEntries(loaded);
      }
    });
    return () => {
      active = false;
    };
  }, [difficultyFilter]);

  const filterButtons: Array<{ id: DifficultyFilter; label: string; testId: string }> = [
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

      <div className="chip-row">
        {filterButtons.map((btn) => (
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
                <th>{dict.leaderboard.colScore}</th>
                <th>{dict.leaderboard.colAvgKm}</th>
                <th>{dict.leaderboard.colAvgTime}</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry, idx) => (
                <tr key={entry.id}>
                  <td>{idx + 1}</td>
                  <td>{entry.nickname}</td>
                  <td style={{ fontWeight: 700, color: 'var(--accent-primary)' }}>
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
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
