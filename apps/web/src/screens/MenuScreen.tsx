// Главный экран меню (MenuScreen).
// Все пользовательские строки берутся из словаря i18n (D8).

import type { I18nDictionary } from '@geo/content';
import type { UserSettings } from '@geo/shared';

export interface MenuScreenProps {
  dict: I18nDictionary;
  settings: UserSettings;
  onToggleLocale: () => void;
  onToggleTheme: () => void;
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

  return (
    <main data-testid="screen-menu" className="screen-container menu-screen">
      <header className="top-bar">
        <div className="game-progress-badge">{settings.nickname}</div>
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
