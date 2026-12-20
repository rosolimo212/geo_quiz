// Экран итогов раунда (ResultScreen): общий счёт, средняя точность, разбор по 12 вопросам и шаринг.

import type { I18nDictionary } from '@geo/content';
import { localize, type Locale, type RoundPlan, type RoundResult } from '@geo/shared';
import { useState } from 'react';
import { formatText } from '../i18n-format.js';
import { localGameClient } from '../services/local-game-client.js';

export interface ResultScreenProps {
  dict: I18nDictionary;
  locale: Locale;
  playerId: string;
  plan: RoundPlan;
  result: RoundResult;
  onPlayAgain: () => void;
  onOtherMode: () => void;
  onBackToMenu: () => void;
}

const FALLBACK_MISSED_KM = 5000;

export function ResultScreen({
  dict,
  locale,
  playerId,
  plan,
  result,
  onPlayAgain,
  onOtherMode,
  onBackToMenu,
}: ResultScreenProps) {
  const [copiedToast, setCopiedToast] = useState<boolean>(false);

  const answeredDistances = result.results
    .map((r) => r.distanceKm)
    .filter((d): d is number => typeof d === 'number' && Number.isFinite(d));

  const avgDistanceKm =
    answeredDistances.length > 0
      ? Math.round(
          answeredDistances.reduce((sum, d) => sum + d, 0) / answeredDistances.length,
        )
      : FALLBACK_MISSED_KM;

  const handleShare = async () => {
    const shareText = formatText(dict.result.shareTemplate, {
      title: localize(plan.title, locale),
      score: result.total,
      max: result.maxPossible,
      avgKm: avgDistanceKm,
    });

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareText);
      }
    } catch {
      // В тестовом окружении или без HTTPS доступ к буферу обмена может быть ограничен
    }

    setCopiedToast(true);
    void localGameClient.logEvent({
      type: 'share_clicked',
      playerId,
      payload: {
        roundId: result.roundId,
        total: result.total,
        avgDistanceKm,
      },
    });
  };

  return (
    <main data-testid="screen-result" className="screen-container">
      <header className="section-header">
        <h1 className="section-title">{dict.result.title}</h1>
        <div className="top-bar-actions">
          <button
            type="button"
            data-testid="btn-share"
            className="btn btn-sm"
            onClick={handleShare}
          >
            {dict.result.share}
          </button>
          <button
            type="button"
            data-testid="btn-back-menu"
            className="btn btn-sm"
            onClick={onBackToMenu}
          >
            {dict.result.backToMenu}
          </button>
        </div>
      </header>

      {copiedToast && (
        <div data-testid="share-copied-toast" className="toast-notice" role="status">
          {dict.result.shareCopied}
        </div>
      )}

      <section className="result-summary-row">
        <div className="stat-box">
          <div className="stat-label">{dict.result.totalScore}</div>
          <div data-testid="result-total-score" className="stat-value">
            {result.total} {formatText(dict.result.outOf, { max: result.maxPossible })}
          </div>
        </div>

        <div className="stat-box">
          <div className="stat-label">{dict.result.avgDistance}</div>
          <div data-testid="result-avg-distance" className="stat-value">
            {formatText(dict.game.distanceKm, { km: avgDistanceKm })}
          </div>
        </div>
      </section>

      <section>
        <div className="settings-label">{dict.result.breakdownTitle}</div>
        <div data-testid="result-breakdown" className="breakdown-list">
          {result.results.map((item) => {
            const capitalName = localize(item.prompt, locale);
            const distLabel =
              item.distanceKm !== null
                ? formatText(dict.game.distanceKm, { km: Math.round(item.distanceKm) })
                : dict.result.noAnswer;
            const pointsLabel = formatText(dict.game.pointsEarned, {
              points: item.points,
            });

            return (
              <div key={item.questionIndex} className="breakdown-item">
                <span style={{ fontWeight: 600 }}>
                  {item.questionIndex + 1}. {capitalName}
                </span>
                <span style={{ color: 'var(--text-secondary)' }}>{distLabel}</span>
                <span style={{ fontWeight: 700, color: 'var(--accent-primary)' }}>
                  {pointsLabel}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      <footer
        style={{
          marginTop: 'auto',
          display: 'flex',
          gap: '10px',
          justifyContent: 'flex-end',
          flexWrap: 'wrap',
        }}
      >
        <button
          type="button"
          data-testid="btn-other-mode"
          className="btn"
          onClick={onOtherMode}
        >
          {dict.result.otherMode}
        </button>
        <button
          type="button"
          data-testid="btn-play-again"
          className="btn btn-primary"
          onClick={onPlayAgain}
        >
          {dict.result.playAgain}
        </button>
      </footer>
    </main>
  );
}
