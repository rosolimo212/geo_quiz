// Экран итогов раунда (ResultScreen, D19):
// 1. Заголовок, тема раунда и сложность.
// 2. Итоговая сумма очков, текстовая оценка раунда (D18) и среднее расстояние, кнопки «Сыграть ещё» / «Другой режим».
// 3. Обзорная карта региона раунда (D26) со всеми вопросами, тапами и дугами промаха.
// 4. Подробная таблица с ответами по всем вопросам — в самом низу.

import type { I18nDictionary } from '@geo/content';
import {
  computeScorePercentage,
  evaluateQuestionGrade,
  evaluateRoundGrade,
  localize,
  type Difficulty,
  type Locale,
  type MapStyle,
  type RoundPlan,
  type RoundResult,
} from '@geo/shared';
import { useMemo, useState } from 'react';
import { formatText } from '../i18n-format.js';
import type { MapMarker } from '../map/MapRenderer.js';
import { getMapPalette } from '../map/palettes.js';
import { WorldMap } from '../map/WorldMap.js';
import { QUESTION_GRADE_TONE, ROUND_GRADE_TONE } from '../grade-colors.js';
import { localGameClient } from '../services/local-game-client.js';

export interface ResultScreenProps {
  dict: I18nDictionary;
  locale: Locale;
  playerId: string;
  mapStyle: MapStyle;
  plan: RoundPlan;
  result: RoundResult;
  onPlayAgain: () => void;
  onOtherMode: () => void;
  onBackToMenu: () => void;
}

const FALLBACK_MISSED_KM = 5000;

function getDifficultyLabel(dict: I18nDictionary, difficulty: Difficulty): string {
  if (difficulty === 'easy') return dict.chooseTheme.difficultyEasy;
  if (difficulty === 'hard') return dict.chooseTheme.difficultyHard;
  return dict.chooseTheme.difficultyNormal;
}

export function ResultScreen({
  dict,
  locale,
  playerId,
  mapStyle,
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

  const roundGrade = evaluateRoundGrade(result.total, result.maxPossible);
  const roundGradeText = dict.result.roundGrades[roundGrade];
  const scorePercent = computeScorePercentage(result.total, result.maxPossible);
  const scorePercentText = formatText(dict.result.scorePercent, { pct: scorePercent });
  const themeTitle = localize(plan.title, locale);
  const difficultyTitle = getDifficultyLabel(dict, plan.difficulty);
  const palette = getMapPalette(mapStyle.palette);

  // Маркеры всех вопросов и ответов для обзорной карты раунда
  const summaryMarkers: MapMarker = useMemo(
    () => ({
      pairs: result.results.map((r) => ({
        label: String(r.questionIndex + 1),
        tap: r.tap,
        target: r.targetPoint,
        showLine: r.tap !== null,
        showRing: false,
      })),
    }),
    [result.results],
  );

  const handleShare = async () => {
    const shareText = formatText(dict.result.shareTemplate, {
      title: `${themeTitle} • ${difficultyTitle}`,
      score: result.total,
      max: result.maxPossible,
      pct: scorePercent,
      grade: roundGradeText,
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
        roundGrade,
        avgDistanceKm,
      },
    });
  };

  return (
    <main data-testid="screen-result" className="screen-container result-screen">
      <header className="section-header result-header">
        <div>
          <h1 className="section-title">{dict.result.title}</h1>
          <div className="result-meta-badges">
            <span data-testid="result-theme-badge" className="meta-badge">
              {dict.result.themeLabel}: <strong>{themeTitle}</strong>
            </span>
            <span data-testid="result-difficulty-badge" className="meta-badge">
              {dict.result.difficultyLabel}: <strong>{difficultyTitle}</strong>
            </span>
          </div>
        </div>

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
            data-testid="btn-other-mode"
            className="btn btn-sm"
            onClick={onOtherMode}
          >
            {dict.result.otherMode}
          </button>
          <button
            type="button"
            data-testid="btn-play-again"
            className="btn btn-primary btn-sm"
            onClick={onPlayAgain}
          >
            {dict.result.playAgain}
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

      {/* Сводка счёта, процент от максимума и текстовая оценка раунда */}
      <section className="result-summary-row">
        <div className="stat-box">
          <div className="stat-label">{dict.result.totalScore}</div>
          <div className="stat-value-row">
            <span data-testid="result-total-score" className="stat-value">
              {result.total} {formatText(dict.result.outOf, { max: result.maxPossible })}
            </span>
            <span
              data-testid="result-score-percent"
              data-value={scorePercent}
              className="stat-percent-badge"
            >
              {scorePercentText}
            </span>
          </div>
          <div
            data-testid="result-round-grade"
            data-grade={roundGrade}
            className={`result-grade-banner grade-${ROUND_GRADE_TONE[roundGrade]}`}
          >
            {roundGradeText}
          </div>
        </div>

        <div className="stat-box">
          <div className="stat-label">{dict.result.avgDistance}</div>
          <div data-testid="result-avg-distance" className="stat-value">
            {formatText(dict.game.distanceKm, { km: avgDistanceKm })}
          </div>
        </div>
      </section>

      {/* Карта со всеми вопросами и ответами раунда */}
      <section className="result-map-section">
        <div className="result-map-header">
          <span className="settings-label" style={{ marginBottom: 0 }}>
            {dict.result.mapTitle}
          </span>
          <div className="result-map-legend">
            <span className="legend-item">
              <span
                className="legend-dot"
                style={{ backgroundColor: palette.targetPinColor }}
              />
              {dict.result.mapLegendTarget}
            </span>
            <span className="legend-item">
              <span
                className="legend-dot"
                style={{ backgroundColor: palette.tapPinColor }}
              />
              {dict.result.mapLegendTap}
            </span>
          </div>
        </div>

        <div data-testid="result-summary-map" className="result-map-box">
          <WorldMap
            style={mapStyle}
            region={plan.region}
            markers={summaryMarkers}
            interactive={false}
          />
        </div>
      </section>

      {/* Таблица ответов по вопросам — в самом низу */}
      <section className="result-breakdown-section">
        <div className="settings-label">{dict.result.breakdownTitle}</div>
        <div data-testid="result-breakdown" className="result-table-wrapper">
          <table className="leaderboard-table result-breakdown-table">
            <thead>
              <tr>
                <th>{dict.result.colNum}</th>
                <th>{dict.result.colTarget}</th>
                <th>{dict.result.colAnswer}</th>
                <th>{dict.result.colDistance}</th>
                <th>{dict.result.colGrade}</th>
                <th>{dict.result.colPoints}</th>
              </tr>
            </thead>
            <tbody>
              {result.results.map((item) => {
                const promptText = localize(item.prompt, locale);
                const hintText = localize(item.hint, locale);
                const answerText = localize(item.place ?? item.prompt, locale);
                const qGrade = evaluateQuestionGrade(item.distanceKm);
                const qGradeLabel = dict.game.grades[qGrade];
                const distLabel =
                  item.distanceKm !== null
                    ? formatText(dict.game.distanceKm, { km: Math.round(item.distanceKm) })
                    : dict.result.noAnswer;
                const pointsLabel = formatText(dict.game.pointsEarned, {
                  points: item.points,
                });

                return (
                  <tr key={item.questionIndex} data-testid={`result-row-${item.questionIndex}`}>
                    <td style={{ fontWeight: 700 }}>{item.questionIndex + 1}</td>
                    <td>
                      <strong>{promptText}</strong>
                      {hintText ? (
                        <span style={{ color: 'var(--text-secondary)', marginLeft: 6 }}>
                          ({hintText})
                        </span>
                      ) : null}
                    </td>
                    <td data-testid={`result-answer-${item.questionIndex}`}>{answerText}</td>
                    <td>{distLabel}</td>
                    <td>
                      <span className={`grade-chip grade-${QUESTION_GRADE_TONE[qGrade]}`}>{qGradeLabel}</span>
                    </td>
                    <td style={{ fontWeight: 700, color: 'var(--accent-primary)' }}>
                      {pointsLabel}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
