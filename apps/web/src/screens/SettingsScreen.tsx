// Экран настроек (SettingsScreen): язык, тема, никнейм, палитра и проекция карты с живым превью.

import type { I18nDictionary } from '@geo/content';
import type {
  Locale,
  MapPaletteName,
  ProjectionName,
  ThemeMode,
  UserSettings,
} from '@geo/shared';
import { useEffect, useState } from 'react';
import { WorldMap } from '../map/WorldMap.js';

export interface SettingsScreenProps {
  dict: I18nDictionary;
  settings: UserSettings;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onResetLocalData: () => void;
  onBackToMenu: () => void;
}

const PALETTE_LIST: readonly MapPaletteName[] = [
  'midnight',
  'emerald',
  'amber',
  'paper',
  'arctic',
];

const PROJECTION_LIST: readonly ProjectionName[] = [
  'naturalEarth1',
  'equirectangular',
  'robinson',
];

export function SettingsScreen({
  dict,
  settings,
  onUpdateSettings,
  onResetLocalData,
  onBackToMenu,
}: SettingsScreenProps) {
  const [nicknameDraft, setNicknameDraft] = useState<string>(settings.nickname);
  const [resetNotice, setResetNotice] = useState<boolean>(false);

  useEffect(() => {
    setNicknameDraft(settings.nickname);
  }, [settings.nickname]);

  const handleLocaleChange = (locale: Locale) => {
    onUpdateSettings({ locale });
  };

  const handleThemeChange = (theme: ThemeMode) => {
    onUpdateSettings({ theme });
  };

  const handleNicknameChange = (value: string) => {
    setNicknameDraft(value);
    onUpdateSettings({ nickname: value });
  };

  const handlePaletteChange = (palette: MapPaletteName) => {
    onUpdateSettings({
      mapStyle: {
        ...settings.mapStyle,
        palette,
      },
    });
  };

  const handleProjectionChange = (projection: ProjectionName) => {
    onUpdateSettings({
      mapStyle: {
        ...settings.mapStyle,
        projection,
      },
    });
  };

  const handleReset = () => {
    onResetLocalData();
    setNicknameDraft(settings.nickname);
    setResetNotice(true);
  };

  return (
    <main data-testid="screen-settings" className="screen-container">
      <header className="section-header">
        <h1 className="section-title">{dict.settings.title}</h1>
        <button
          type="button"
          data-testid="btn-back-menu"
          className="btn btn-sm"
          onClick={onBackToMenu}
        >
          {dict.settings.backToMenu}
        </button>
      </header>

      {resetNotice && (
        <div className="toast-notice" role="status">
          {dict.settings.resetConfirm}
        </div>
      )}

      <div className="settings-grid">
        <div>
          <div className="settings-group">
            <span className="settings-label">{dict.settings.language}</span>
            <div className="chip-row">
              <button
                type="button"
                data-testid="settings-lang-ru"
                className={`btn btn-sm ${settings.locale === 'ru' ? 'btn-active' : ''}`}
                onClick={() => handleLocaleChange('ru')}
              >
                {dict.settings.languageRu}
              </button>
              <button
                type="button"
                data-testid="settings-lang-en"
                className={`btn btn-sm ${settings.locale === 'en' ? 'btn-active' : ''}`}
                onClick={() => handleLocaleChange('en')}
              >
                {dict.settings.languageEn}
              </button>
            </div>
          </div>

          <div className="settings-group">
            <span className="settings-label">{dict.settings.theme}</span>
            <div className="chip-row">
              <button
                type="button"
                data-testid="settings-theme-dark"
                className={`btn btn-sm ${settings.theme === 'dark' ? 'btn-active' : ''}`}
                onClick={() => handleThemeChange('dark')}
              >
                {dict.settings.themeDark}
              </button>
              <button
                type="button"
                data-testid="settings-theme-light"
                className={`btn btn-sm ${settings.theme === 'light' ? 'btn-active' : ''}`}
                onClick={() => handleThemeChange('light')}
              >
                {dict.settings.themeLight}
              </button>
            </div>
          </div>

          <div className="settings-group">
            <label htmlFor="settings-nickname-input" className="settings-label">
              {dict.settings.nickname}
            </label>
            <input
              id="settings-nickname-input"
              data-testid="settings-nickname-input"
              type="text"
              className="settings-input"
              value={nicknameDraft}
              placeholder={dict.settings.nicknamePlaceholder}
              maxLength={32}
              onChange={(e) => handleNicknameChange(e.target.value)}
            />
          </div>

          <div className="settings-group">
            <span className="settings-label">{dict.settings.mapPalette}</span>
            <div className="chip-row">
              {PALETTE_LIST.map((paletteName) => (
                <button
                  key={paletteName}
                  type="button"
                  data-testid={`settings-palette-${paletteName}`}
                  className={`btn btn-sm ${
                    settings.mapStyle.palette === paletteName ? 'btn-active' : ''
                  }`}
                  onClick={() => handlePaletteChange(paletteName)}
                >
                  {dict.settings.palettes[paletteName]}
                </button>
              ))}
            </div>
          </div>

          <div className="settings-group">
            <span className="settings-label">{dict.settings.mapProjection}</span>
            <div className="chip-row">
              {PROJECTION_LIST.map((projName) => (
                <button
                  key={projName}
                  type="button"
                  data-testid={`settings-projection-${projName}`}
                  className={`btn btn-sm ${
                    settings.mapStyle.projection === projName ? 'btn-active' : ''
                  }`}
                  onClick={() => handleProjectionChange(projName)}
                >
                  {dict.settings.projections[projName]}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div>
          <div className="settings-preview-box">
            <WorldMap style={settings.mapStyle} interactive={false} />
          </div>

          <div style={{ marginTop: '12px' }}>
            <button
              type="button"
              data-testid="settings-reset-btn"
              className="btn btn-danger btn-sm"
              onClick={handleReset}
            >
              {dict.settings.resetData}
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
