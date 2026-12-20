// Игровой экран (GameScreen): компактный HUD (высота от короткой стороны экрана, D32) +
// карта региона раунда во весь остаток экрана.
// В HUD — текст задания темы (plan.task), вопрос и подсказка. После клика по карте (или таймаута)
// показывает окошко сбоку (D39) с правильным ответом, расстоянием, оценкой (D18) и очками.

import type { I18nDictionary } from '@geo/content';
import {
  evaluateQuestionGrade,
  formatFactDate,
  formatFactValue,
  localize,
  scoreQuestion,
  type Answer,
  type GeoPoint,
  type QuestionResult,
  type RoundPlan,
  type UserSettings,
} from '@geo/shared';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import {
  chooseFeedbackPlacement,
  clampFeedbackPosition,
  type FeedbackDock,
  type FeedbackValign,
} from '../feedback-dock.js';
import { formatText } from '../i18n-format.js';
import { updateGeoRuntimeState } from '../invariants.js';
import { WorldMap, type WorldMapHandle } from '../map/WorldMap.js';
import { localGameClient } from '../services/local-game-client.js';

const TIMER_TICK_MS = 100;

export interface GameScreenProps {
  dict: I18nDictionary;
  settings: UserSettings;
  plan: RoundPlan;
  onFinishRound: (answers: Answer[]) => void;
  onQuitToMenu: () => void;
}

export function GameScreen({
  dict,
  settings,
  plan,
  onFinishRound,
  onQuitToMenu,
}: GameScreenProps) {
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [currentScore, setCurrentScore] = useState<number>(0);
  const [answeredResult, setAnsweredResult] = useState<QuestionResult | null>(null);
  const [feedbackDock, setFeedbackDock] = useState<FeedbackDock>('right');
  const [feedbackValign, setFeedbackValign] = useState<FeedbackValign>('center');
  const [feedbackDragPos, setFeedbackDragPos] = useState<{ left: number; top: number } | null>(null);
  const mapRef = useRef<WorldMapHandle | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const feedbackRef = useRef<HTMLDivElement | null>(null);
  const dragOffsetRef = useRef<{ dx: number; dy: number } | null>(null);

  const currentQuestion = plan.questions[currentIndex] ?? plan.questions[0]!;
  const timeLimitMs = currentQuestion.timeLimitMs;

  const [remainingMs, setRemainingMs] = useState<number>(timeLimitMs);

  const questionStartRef = useRef<number>(Date.now());
  const isAnsweredRef = useRef<boolean>(false);
  const answersRef = useRef<Answer[]>(answers);
  answersRef.current = answers;

  // Синхронизируем глобальное состояние инвариантов window.__geo
  useEffect(() => {
    updateGeoRuntimeState({
      screen: 'game',
      roundId: plan.roundId,
      difficulty: plan.difficulty,
      configId: plan.configId,
      region: plan.region,
      targetPoint: currentQuestion.point,
      questionIndex: currentIndex,
      questionCount: plan.questions.length,
      score: currentScore,
      remainingMs,
      isQuestionAnswered: answeredResult !== null,
    });
  }, [
    plan.roundId,
    plan.configId,
    plan.region,
    plan.difficulty,
    plan.questions.length,
    currentQuestion.point,
    currentIndex,
    currentScore,
    remainingMs,
    answeredResult,
  ]);

  // Переход к следующему вопросу или завершению раунда
  const handleAdvanceQuestion = useCallback(() => {
    const nextIdx = currentIndex + 1;
    if (nextIdx >= plan.questions.length) {
      onFinishRound(answersRef.current);
      return;
    }

    const nextQuestion = plan.questions[nextIdx]!;
    isAnsweredRef.current = false;
    questionStartRef.current = Date.now();
    setAnsweredResult(null);
    setFeedbackDragPos(null);
    setRemainingMs(nextQuestion.timeLimitMs);
    setCurrentIndex(nextIdx);
  }, [currentIndex, onFinishRound, plan.questions]);

  // Фиксация таймаута по текущему вопросу
  const handleTimeout = useCallback(() => {
    if (isAnsweredRef.current) return;
    isAnsweredRef.current = true;

    const timeoutAnswer: Answer = {
      questionIndex: currentQuestion.index,
      tap: null,
      elapsedMs: timeLimitMs,
    };

    const result = scoreQuestion(currentQuestion, timeoutAnswer, plan.scoring);
    const updatedAnswers = [...answersRef.current, timeoutAnswer];
    answersRef.current = updatedAnswers;
    setAnswers(updatedAnswers);
    setRemainingMs(0);
    setAnsweredResult(result);

    void localGameClient.logEvent({
      type: 'question_timeout',
      playerId: settings.playerId,
      payload: {
        roundId: plan.roundId,
        questionIndex: currentQuestion.index,
        targetId: currentQuestion.targetId,
        timeLimitMs,
      },
    });
  }, [currentQuestion, plan.roundId, plan.scoring, settings.playerId, timeLimitMs]);

  // Обратный отсчёт времени активного вопроса
  useEffect(() => {
    if (answeredResult !== null) {
      return;
    }

    questionStartRef.current = Date.now();
    setRemainingMs(timeLimitMs);

    const intervalId = window.setInterval(() => {
      if (isAnsweredRef.current) return;
      const elapsed = Math.max(0, Date.now() - questionStartRef.current);
      const nextRemaining = Math.max(0, timeLimitMs - elapsed);
      setRemainingMs(nextRemaining);
      if (nextRemaining <= 0) {
        window.clearInterval(intervalId);
        handleTimeout();
      }
    }, TIMER_TICK_MS);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [currentIndex, answeredResult, timeLimitMs, handleTimeout]);

  // Обработка клика/тапа по карте
  const handleMapTap = useCallback(
    (geo: GeoPoint) => {
      if (isAnsweredRef.current || answeredResult !== null) {
        return;
      }
      isAnsweredRef.current = true;

      const rawElapsed = Math.max(0, Date.now() - questionStartRef.current);
      const elapsedMs = Math.min(timeLimitMs, rawElapsed);
      const remaining = Math.max(0, timeLimitMs - elapsedMs);

      const answer: Answer = {
        questionIndex: currentQuestion.index,
        tap: geo,
        elapsedMs,
      };

      const result = scoreQuestion(currentQuestion, answer, plan.scoring);
      const updatedAnswers = [...answersRef.current, answer];
      answersRef.current = updatedAnswers;

      setAnswers(updatedAnswers);
      setRemainingMs(remaining);
      setCurrentScore((prev) => prev + result.points);
      setAnsweredResult(result);

      void localGameClient.logEvent({
        type: 'question_answered',
        playerId: settings.playerId,
        payload: {
          roundId: plan.roundId,
          questionIndex: currentQuestion.index,
          targetId: currentQuestion.targetId,
          tap: geo,
          elapsedMs,
          distanceKm: result.distanceKm,
          points: result.points,
        },
      });
    },
    [answeredResult, currentQuestion, plan.roundId, plan.scoring, settings.playerId, timeLimitMs],
  );

  const progressText = formatText(dict.game.questionProgress, {
    current: currentIndex + 1,
    total: plan.questions.length,
  });
  const taskText = plan.task ? localize(plan.task, settings.locale) : dict.game.defaultTask;
  const promptText = localize(currentQuestion.prompt, settings.locale);
  const hintText = localize(currentQuestion.hint, settings.locale);
  // Подпись правильного ответа: место (стадион, город рождения), иначе сам вопрос
  const answerText = localize(currentQuestion.place ?? currentQuestion.prompt, settings.locale);

  const remainingSecText = (Math.max(0, remainingMs) / 1000).toFixed(1);
  const timerText = formatText(dict.game.elapsedTime, { sec: remainingSecText });
  const timerPercent =
    timeLimitMs > 0 ? Math.max(0, Math.min(100, (remainingMs / timeLimitMs) * 100)) : 0;

  const isLastQuestion = currentIndex >= plan.questions.length - 1;

  // Окно результата уводим влево или вправо, чтобы были видны точка тапа и точка цели (D39)
  useLayoutEffect(() => {
    if (answeredResult === null) return;

    const placeModal = () => {
      if (feedbackDragPos) return;
      const stage = stageRef.current;
      const map = mapRef.current;
      const modal = feedbackRef.current;
      if (!stage || !map || !modal) return;
      const stageRect = stage.getBoundingClientRect();
      const markers: { x: number; y: number; role: 'tap' | 'target' }[] = [];
      const targetPx = map.toClient(currentQuestion.point);
      if (targetPx) {
        markers.push({ x: targetPx.x - stageRect.left, y: targetPx.y - stageRect.top, role: 'target' });
      }
      if (answeredResult.tap) {
        const tapPx = map.toClient(answeredResult.tap);
        if (tapPx) markers.push({ x: tapPx.x - stageRect.left, y: tapPx.y - stageRect.top, role: 'tap' });
      }
      const modalRect = modal.getBoundingClientRect();
      const next = chooseFeedbackPlacement({
        stageWidth: stageRect.width,
        stageHeight: stageRect.height,
        modalWidth: modalRect.width,
        modalHeight: modalRect.height,
        markers,
      });
      setFeedbackDock((prev) => (prev === next.dock ? prev : next.dock));
      setFeedbackValign((prev) => (prev === next.valign ? prev : next.valign));
    };

    placeModal();
    window.addEventListener('resize', placeModal);
    return () => {
      window.removeEventListener('resize', placeModal);
    };
  }, [answeredResult, currentQuestion.point, feedbackDragPos]);

  const moveFeedbackToPointer = (clientX: number, clientY: number) => {
    const offset = dragOffsetRef.current;
    const stage = stageRef.current;
    const modal = feedbackRef.current;
    if (!offset || !stage || !modal) return;
    const stageRect = stage.getBoundingClientRect();
    const modalRect = modal.getBoundingClientRect();
    setFeedbackDragPos(
      clampFeedbackPosition({
        left: clientX - stageRect.left - offset.dx,
        top: clientY - stageRect.top - offset.dy,
        stageWidth: stageRect.width,
        stageHeight: stageRect.height,
        modalWidth: modalRect.width,
        modalHeight: modalRect.height,
      }),
    );
  };

  const stopFeedbackDrag = () => {
    dragOffsetRef.current = null;
  };

  const handleFeedbackPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button')) return;
    const stage = stageRef.current;
    const modal = feedbackRef.current;
    if (!stage || !modal) return;
    const stageRect = stage.getBoundingClientRect();
    const modalRect = modal.getBoundingClientRect();
    dragOffsetRef.current = {
      dx: event.clientX - modalRect.left,
      dy: event.clientY - modalRect.top,
    };
    setFeedbackDragPos({
      left: modalRect.left - stageRect.left,
      top: modalRect.top - stageRect.top,
    });
    const onMove = (moveEvent: globalThis.PointerEvent) => {
      moveFeedbackToPointer(moveEvent.clientX, moveEvent.clientY);
    };
    const onUp = () => {
      stopFeedbackDrag();
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    modal.setPointerCapture?.(event.pointerId);
  };

  const markers = answeredResult
    ? {
        tap: answeredResult.tap,
        target: currentQuestion.point,
        showLine: answeredResult.tap !== null,
      }
    : undefined;

  const questionGrade =
    answeredResult !== null ? evaluateQuestionGrade(answeredResult.distanceKm) : null;
  const questionGradeLabel = questionGrade ? dict.game.grades[questionGrade] : '';

  return (
    <div data-testid="screen-game" className="game-screen">
      <header data-testid="game-hud" className="game-hud">
        <div className="game-hud-left">
          <span data-testid="game-progress" className="game-progress-badge">
            {progressText}
          </span>
        </div>

        <div className="game-hud-center">
          <span data-testid="game-task" className="game-task-text">
            {taskText}
          </span>
          <span className="game-question-line">
            <span data-testid="game-prompt" className="game-prompt-text">
              {promptText}
            </span>
            {hintText ? (
              <span data-testid="game-hint" className="game-hint-text">
                {hintText}
              </span>
            ) : null}
          </span>
        </div>

        <div className="game-hud-right">
          <span
            data-testid="game-timer"
            data-value={Math.max(0, Math.round(remainingMs))}
            className="game-timer-pill"
          >
            {timerText}
          </span>
          <span
            data-testid="game-score"
            data-value={currentScore}
            className="game-score-pill"
          >
            {currentScore} {dict.game.pointsUnit}
          </span>
          <button
            type="button"
            data-testid="btn-quit-game"
            className="btn btn-sm"
            onClick={onQuitToMenu}
          >
            {dict.game.quitGame}
          </button>
        </div>

        <div className="game-timer-bar-track">
          <div
            className="game-timer-bar-fill"
            style={{ width: `${timerPercent.toFixed(1)}%` }}
          />
        </div>
      </header>

      <div data-testid="game-map-stage" className="game-map-stage" ref={stageRef}>
        <WorldMap
          ref={mapRef}
          style={settings.mapStyle}
          region={plan.region}
          perfectRadiusKm={plan.scoring.perfectRadiusKm}
          markers={markers}
          interactive={answeredResult === null}
          onMapTap={handleMapTap}
          isGameMap
        />

        {answeredResult !== null && questionGrade !== null && (
          <div
            ref={feedbackRef}
            data-testid="question-feedback"
            data-grade={questionGrade}
            data-dock={feedbackDock}
            data-valign={feedbackValign}
            data-dragged={feedbackDragPos ? 'true' : undefined}
            className={`question-feedback-modal grade-${questionGrade} dock-${feedbackDock} valign-${feedbackValign}${
              feedbackDragPos ? ' is-dragged' : ''
            }`}
            style={
              feedbackDragPos
                ? { left: `${feedbackDragPos.left}px`, top: `${feedbackDragPos.top}px` }
                : undefined
            }
            role="dialog"
            aria-live="polite"
            onPointerDown={handleFeedbackPointerDown}
          >
            <div data-testid="feedback-grade" className="feedback-grade-title">
              {questionGradeLabel}
            </div>

            <div data-testid="feedback-answer" className="feedback-answer-line">
              <span className="feedback-stat-label">{dict.game.answerLabel}:</span>{' '}
              <strong>{answerText}</strong>
            </div>

            <div className="feedback-stats-row">
              {answeredResult.tap !== null && answeredResult.distanceKm !== null && (
                <div className="feedback-stat-pill">
                  <span className="feedback-stat-label">{dict.game.distanceLabel}:</span>
                  <strong data-testid="feedback-distance" className="feedback-stat-value">
                    {formatText(dict.game.distanceKm, {
                      km: Math.round(answeredResult.distanceKm),
                    })}
                  </strong>
                </div>
              )}

              <div className="feedback-stat-pill">
                <strong data-testid="feedback-points" className="feedback-points">
                  {formatText(dict.game.pointsEarned, { points: answeredResult.points })}
                </strong>
              </div>
            </div>

            {answeredResult.facts && answeredResult.facts.length > 0 && (
              <dl data-testid="feedback-facts" className="feedback-facts">
                {[...answeredResult.facts]
                  .sort((a, b) => Number(b.type === 'blurb') - Number(a.type === 'blurb'))
                  .map((fact, index) =>
                    fact.type === 'blurb' ? (
                      <div key={`${fact.type}-${index}`} className="feedback-fact-blurb">
                        {formatFactValue(fact, settings.locale)}
                      </div>
                    ) : (
                      <div key={`${fact.type}-${index}`} className="feedback-fact">
                        <dt>{dict.facts[fact.type]}</dt>
                        <dd>
                          {formatFactValue(fact, settings.locale)}
                          {fact.type === 'netWorth' && fact.date ? (
                            <span className="feedback-fact-source">
                              {formatText(dict.facts.netWorthSource, {
                                date: formatFactDate(fact.date, settings.locale),
                              })}
                            </span>
                          ) : null}
                        </dd>
                      </div>
                    ),
                  )}
              </dl>
            )}

            <button
              type="button"
              data-testid="next-question-btn"
              className="btn btn-primary btn-sm feedback-next-btn"
              onClick={handleAdvanceQuestion}
            >
              {isLastQuestion ? dict.game.finishRound : dict.game.nextQuestion}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
