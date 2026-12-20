// Экран выбора темы (пака, D24) и сложности (ChooseThemeScreen).
// Темы — адаптивная сетка карточек (рассчитана на 4–20 паков в 844×390, сетка прокручивается).
// Темы, для которых на выбранной сложности не хватает целей, показываются неактивными.

import type { I18nDictionary } from '@geo/content';
import {
  DIFFICULTY_TIME_LIMIT_MS,
  applyDifficultyToScoring,
  localize,
  type Difficulty,
  type Locale,
  type RoundConfig,
} from '@geo/shared';
import { formatText } from '../i18n-format.js';

export interface ChooseThemeScreenProps {
  dict: I18nDictionary;
  locale: Locale;
  configs: RoundConfig[];
  selectedConfigId: string;
  selectedDifficulty: Difficulty;
  isPlayable: (configId: string, difficulty: Difficulty) => boolean;
  onSelectConfig: (configId: string) => void;
  onSelectDifficulty: (difficulty: Difficulty) => void;
  onStartRound: () => void;
  onBackToMenu: () => void;
}

export function ChooseThemeScreen({
  dict,
  locale,
  configs,
  selectedConfigId,
  selectedDifficulty,
  isPlayable,
  onSelectConfig,
  onSelectDifficulty,
  onStartRound,
  onBackToMenu,
}: ChooseThemeScreenProps) {
  const difficultyOptions: Array<{ value: Difficulty; label: string }> = [
    { value: 'easy', label: dict.chooseTheme.difficultyEasy },
    { value: 'normal', label: dict.chooseTheme.difficultyNormal },
    { value: 'hard', label: dict.chooseTheme.difficultyHard },
  ];

  const timePerQuestionSec = DIFFICULTY_TIME_LIMIT_MS[selectedDifficulty] / 1000;
  const canStart = isPlayable(selectedConfigId, selectedDifficulty);

  return (
    <main data-testid="screen-choose-theme" className="screen-container choose-theme-screen">
      <header className="section-header">
        <div>
          <h1 className="section-title">{dict.chooseTheme.title}</h1>
          <div className="section-subtitle">{dict.chooseTheme.subtitle}</div>
        </div>
        <button
          type="button"
          data-testid="btn-back-menu"
          className="btn btn-sm"
          onClick={onBackToMenu}
        >
          {dict.chooseTheme.backToMenu}
        </button>
      </header>

      <section className="theme-toolbar">
        <div className="filter-group">
          <span className="settings-label">{dict.chooseTheme.difficulty}:</span>
          <div className="chip-row">
            {difficultyOptions.map((opt) => (
              <button
                key={opt.value}
                type="button"
                data-testid={`difficulty-${opt.value}`}
                className={`btn btn-sm ${selectedDifficulty === opt.value ? 'btn-active' : ''}`}
                onClick={() => onSelectDifficulty(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          data-testid="btn-start-round"
          className="btn btn-primary"
          disabled={!canStart}
          onClick={onStartRound}
        >
          {dict.chooseTheme.startRound}
        </button>
      </section>

      <section data-testid="theme-grid" className="theme-grid" aria-label={dict.chooseTheme.selectRound}>
        {configs.map((cfg) => {
          const isSelected = cfg.id === selectedConfigId;
          const available = isPlayable(cfg.id, selectedDifficulty);
          const region = cfg.region ?? 'world';
          return (
            <button
              key={cfg.id}
              type="button"
              data-testid={`round-card-${cfg.id}`}
              data-available={available ? 'true' : 'false'}
              aria-pressed={isSelected}
              disabled={!available}
              className={`card card-selectable theme-card ${isSelected ? 'card-selected' : ''}`}
              onClick={() => onSelectConfig(cfg.id)}
            >
              <div className="theme-card-head">
                <span className="theme-card-title">{localize(cfg.title, locale)}</span>
                <span
                  data-testid={`round-region-${cfg.id}`}
                  className={`region-badge region-${region}`}
                >
                  {dict.chooseTheme.regions[region]}
                </span>
              </div>
              {cfg.description && (
                <div className="theme-card-description">{localize(cfg.description, locale)}</div>
              )}
              {available ? (
                <div className="theme-card-stats">
                  <span>
                    {formatText(dict.chooseTheme.questionsCount, { count: cfg.questionCount })}
                  </span>
                  <span>
                    {formatText(dict.chooseTheme.timePerQuestion, { sec: timePerQuestionSec })}
                  </span>
                  <span data-testid="choose-theme-max-points">
                    {formatText(dict.chooseTheme.maxPointsPerQuestion, {
                      pts: applyDifficultyToScoring(cfg.scoring, selectedDifficulty).maxPoints,
                    })}
                  </span>
                </div>
              ) : (
                <div data-testid={`round-unavailable-${cfg.id}`} className="theme-card-stats muted">
                  {dict.chooseTheme.notEnoughTargets}
                </div>
              )}
            </button>
          );
        })}
      </section>
    </main>
  );
}
