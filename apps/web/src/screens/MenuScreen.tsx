// Главный экран меню (MenuScreen).
// Все пользовательские строки берутся из словаря i18n (D8).
// Приветствие и смена имени — D47.

import type { I18nDictionary } from '@geo/content';
import type { UserSettings } from '@geo/shared';
import { useEffect, useState } from 'react';
import { formatText } from '../i18n-format.js';

export interface MenuScreenProps {
  dict: I18nDictionary;
  settings: UserSettings;
  onToggleLocale: () => void;
  onToggleTheme: () => void;
  onChangeNickname: (nickname: string) => void;
  onQuickPlay: () => void;
  onChooseTheme: () => void;
  onOpenLeaderboard: () => void;
  onOpenSettings: () => void;
  onOpenPvp: () => void;
}

export function MenuScreen({
  dict,
  settings,
  onToggleLocale,
  onToggleTheme,
  onChangeNickname,
  onQuickPlay,
  onChooseTheme,
  onOpenLeaderboard,
  onOpenSettings,
  onOpenPvp,
}: MenuScreenProps) {
  const currentLangLabel =
    settings.locale === 'ru' ? dict.settings.languageRu : dict.settings.languageEn;
  const currentThemeLabel =
    settings.theme === 'dark' ? dict.settings.themeDark : dict.settings.themeLight;
  const [editingName, setEditingName] = useState(false);
  const [nicknameDraft, setNicknameDraft] = useState(settings.nickname);

  useEffect(() => {
    setNicknameDraft(settings.nickname);
  }, [settings.nickname]);

  const greeting = formatText(dict.menu.hello, { name: settings.nickname });

  const saveNickname = () => {
    onChangeNickname(nicknameDraft);
    setEditingName(false);
  };

  return (
    <main data-testid="screen-menu" className="screen-container menu-screen">
      <header className="top-bar">
        <div className="menu-identity">
          {editingName ? (
            <form
              className="menu-name-form"
              onSubmit={(event) => {
                event.preventDefault();
                saveNickname();
              }}
            >
              <input
                data-testid="menu-nickname-input"
                type="text"
                className="settings-input menu-nickname-input"
                value={nicknameDraft}
                placeholder={dict.settings.nicknamePlaceholder}
                maxLength={32}
                autoFocus
                onChange={(event) => setNicknameDraft(event.target.value)}
              />
              <button
                type="submit"
                data-testid="menu-nickname-save"
                className="btn btn-sm btn-primary"
              >
                {dict.menu.saveName}
              </button>
            </form>
          ) : (
            <>
              <div data-testid="menu-greeting" className="menu-greeting">
                {greeting}
              </div>
              <button
                type="button"
                data-testid="menu-change-name"
                className="btn btn-sm"
                onClick={() => setEditingName(true)}
              >
                {dict.menu.changeName}
              </button>
            </>
          )}
        </div>
        <div className="top-bar-actions">
          <button
            type="button"
            data-testid="lang-toggle"
            className="btn btn-sm"
            onClick={onToggleLocale}
          >
            {currentLangLabel}
          </button>
          <button
            type="button"
            data-testid="theme-toggle"
            className="btn btn-sm"
            onClick={onToggleTheme}
          >
            {currentThemeLabel}
          </button>
        </div>
      </header>

      <section className="menu-hero">
        <h1 className="menu-title">{dict.app.title}</h1>
        <p className="menu-subtitle">{dict.app.subtitle}</p>
        <p className="menu-tagline">{dict.app.tagline}</p>
      </section>

      <nav className="menu-grid">
        <button
          type="button"
          data-testid="btn-quick-play"
          className="btn btn-primary"
          onClick={onQuickPlay}
        >
          {dict.menu.quickPlay}
        </button>

        <button
          type="button"
          data-testid="btn-choose-theme"
          className="btn"
          onClick={onChooseTheme}
        >
          {dict.menu.chooseTheme}
        </button>

        <button
          type="button"
          data-testid="btn-leaderboard"
          className="btn"
          onClick={onOpenLeaderboard}
        >
          {dict.menu.leaderboard}
        </button>

        <button
          type="button"
          data-testid="btn-settings"
          className="btn"
          onClick={onOpenSettings}
        >
          {dict.menu.settings}
        </button>

        <button
          type="button"
          data-testid="btn-pvp"
          className="btn"
          onClick={onOpenPvp}
        >
          {dict.menu.pvpBattle}
        </button>
      </nav>
    </main>
  );
}
