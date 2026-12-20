// Экран выбора темы раунда и сложности (ChooseThemeScreen).

import type { I18nDictionary } from '@geo/content';
import { localize, type Difficulty, type Locale, type RoundConfig } from '@geo/shared';
import { formatText } from '../i18n-format.js';

export interface ChooseThemeScreenProps {
  dict: I18nDictionary;
  locale: Locale;
  configs: RoundConfig[];
  selectedConfigId: string;
  selectedDifficulty: Difficulty;
  onSelectConfig: (configId: string) => void;
  onSelectDifficulty: (difficulty: Difficulty) => void;
  onStartRound: () => void;
  onBackToMenu: () => void;
}

const TIME_BY_DIFFICULTY_SEC: Record<Difficulty, number> = {
  easy: 10,
  normal: 7,
  hard: 5,
};

export function ChooseThemeScreen({
  dict,
  locale,
  configs,
  selectedConfigId,
  selectedDifficulty,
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

  const timePerQuestionSec = TIME_BY_DIFFICULTY_SEC[selectedDifficulty];

  return (
    <main data-testid="screen-choose-theme" className="screen-container">
      <header className="section-header">
        <div>
          <h1 className="section-title">{dict.chooseTheme.title}</h1>
          <div style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
            {dict.chooseTheme.subtitle}
          </div>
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

      <section className="settings-group">
        <span className="settings-label">{dict.chooseTheme.selectRound}</span>
        <div className="chip-row">
          {configs.map((cfg) => {
            const isSelected = cfg.id === selectedConfigId;
            return (
              <button
                key={cfg.id}
                type="button"
                data-testid={`round-card-${cfg.id}`}
                className={`card card-selectable ${isSelected ? 'card-selected' : ''}`}
                onClick={() => onSelectConfig(cfg.id)}
              >
                <div style={{ fontWeight: 700, fontSize: '16px' }}>
                  {localize(cfg.title, locale)}
                </div>
                {cfg.description && (
                  <div
                    style={{
                      fontSize: '13px',
                      color: 'var(--text-secondary)',
                      marginTop: '4px',
                    }}
                  >
                    {localize(cfg.description, locale)}
                  </div>
                )}
                <div
                  style={{
                    display: 'flex',
                    gap: '12px',
                    marginTop: '8px',
                    fontSize: '12px',
                    color: 'var(--accent-primary)',
                    fontWeight: 600,
                  }}
                >
                  <span>
                    {formatText(dict.chooseTheme.questionsCount, {
                      count: cfg.questionCount,
                    })}
                  </span>
                  <span>
                    {formatText(dict.chooseTheme.timePerQuestion, {
                      sec: timePerQuestionSec,
                    })}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <section className="settings-group">
        <span className="settings-label">{dict.chooseTheme.difficulty}</span>
        <div className="chip-row">
          {difficultyOptions.map((opt) => (
            <button
              key={opt.value}
              type="button"
              data-testid={`difficulty-${opt.value}`}
              className={`btn ${selectedDifficulty === opt.value ? 'btn-active' : ''}`}
              onClick={() => onSelectDifficulty(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </section>

      <div style={{ marginTop: 'auto', display: 'flex', justifyContent: 'flex-end' }}>
        <button
          type="button"
          data-testid="btn-start-round"
          className="btn btn-primary"
          onClick={onStartRound}
        >
          {dict.chooseTheme.startRound}
        </button>
      </div>
    </main>
  );
}
