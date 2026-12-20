// Корневой компонент приложения GeoDarts.
// Управляет навигацией между экранами, пользовательскими настройками, темой и хуком window.__geo.

import { getDictionary, roundConfigs } from '@geo/content';
import {
  createSeededRng,
  type Answer,
  type Difficulty,
  type RoundConfig,
  type RoundPlan,
  type RoundResult,
  type UserSettings,
} from '@geo/shared';
import { useCallback, useEffect, useState } from 'react';
import { DebugOverlay, isDebugOverlayEnabled } from './components/DebugOverlay.js';
import { RotateHint } from './components/RotateHint.js';
import {
  registerGeoGlobalHook,
  updateGeoRuntimeState,
  type ScreenName,
} from './invariants.js';
import { ChooseThemeScreen } from './screens/ChooseThemeScreen.js';
import { GameScreen } from './screens/GameScreen.js';
import { LeaderboardScreen } from './screens/LeaderboardScreen.js';
import { MenuScreen } from './screens/MenuScreen.js';
import { PvpScreen } from './screens/PvpScreen.js';
import { ResultScreen } from './screens/ResultScreen.js';
import { SettingsScreen } from './screens/SettingsScreen.js';
import { localGameClient } from './services/local-game-client.js';
import { loadSettings, saveSettings } from './services/settings-store.js';
import './styles.css';

// Регистрируем window.__geo сразу при загрузке модуля
registerGeoGlobalHook();

const QUICK_PLAY_DIFFICULTY: Difficulty = 'normal';

// Быстрая игра: случайная играбельная тема, генератор засевается текущим временем
export function pickQuickPlayConfig(
  playable: readonly RoundConfig[],
  seed: string = Date.now().toString(36),
): RoundConfig | null {
  if (playable.length === 0) return null;
  const idx = Math.floor(createSeededRng(seed)() * playable.length);
  return playable[Math.min(idx, playable.length - 1)] ?? null;
}

function isConfigPlayable(configId: string, difficulty: Difficulty): boolean {
  return localGameClient.canCreateRound(configId, difficulty);
}

export function App() {
  const [settings, setSettings] = useState<UserSettings>(() => loadSettings());
  const [screen, setScreen] = useState<ScreenName>('menu');
  const [selectedConfigId, setSelectedConfigId] = useState<string>(() => {
    const playable = localGameClient.playableConfigs(QUICK_PLAY_DIFFICULTY);
    // Столицы — тема по умолчанию; остальные паки идут в порядке имён файлов
    return (
      playable.find((c) => c.id === 'capitals')?.id ??
      playable[0]?.id ??
      roundConfigs[0]?.id ??
      'capitals'
    );
  });
  const [selectedDifficulty, setSelectedDifficulty] = useState<Difficulty>('normal');
  const [activePlan, setActivePlan] = useState<RoundPlan | null>(null);
  const [lastResult, setLastResult] = useState<RoundResult | null>(null);
  const [showDebugOverlay] = useState<boolean>(
    () => typeof window !== 'undefined' && isDebugOverlayEnabled(),
  );

  const dict = getDictionary(settings.locale);

  // Применяем тему и язык к корневому элементу документа
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', settings.theme);
      document.documentElement.lang = settings.locale;
    }
  }, [settings.theme, settings.locale]);

  // Регистрируем глобальный хук при монтировании и синхронизируем базовые поля состояния
  useEffect(() => {
    registerGeoGlobalHook();
  }, []);

  useEffect(() => {
    updateGeoRuntimeState({
      screen,
      locale: settings.locale,
      theme: settings.theme,
      nickname: settings.nickname,
      mapStyle: settings.mapStyle,
      roundId: activePlan?.roundId ?? null,
      difficulty: activePlan?.difficulty ?? selectedDifficulty,
    });
  }, [screen, settings, activePlan, selectedDifficulty]);

  const handleUpdateSettings = useCallback((patch: Partial<UserSettings>) => {
    const next = saveSettings(patch);
    setSettings(next);
    void localGameClient.logEvent({
      type: 'settings_changed',
      playerId: next.playerId,
      payload: patch as Record<string, unknown>,
    });
  }, []);

  const handleToggleLocale = useCallback(() => {
    const nextLocale = settings.locale === 'ru' ? 'en' : 'ru';
    handleUpdateSettings({ locale: nextLocale });
  }, [settings.locale, handleUpdateSettings]);

  const handleToggleTheme = useCallback(() => {
    const nextTheme = settings.theme === 'dark' ? 'light' : 'dark';
    handleUpdateSettings({ theme: nextTheme });
  }, [settings.theme, handleUpdateSettings]);

  const handleResetLocalData = useCallback(() => {
    localGameClient.clearAll();
    const fresh = loadSettings();
    setSettings(fresh);
  }, []);

  const startRound = useCallback(
    async (configId: string, difficulty: Difficulty) => {
      let plan: RoundPlan;
      try {
        plan = await localGameClient.createRound(configId, undefined, difficulty);
      } catch {
        // Тема без достаточного числа целей не запускается; игрок остаётся на текущем экране
        return;
      }
      setSelectedConfigId(configId);
      setSelectedDifficulty(difficulty);
      setActivePlan(plan);
      setLastResult(null);
      setScreen('game');
    },
    [],
  );

  const handleQuickPlay = useCallback(() => {
    const picked = pickQuickPlayConfig(localGameClient.playableConfigs(QUICK_PLAY_DIFFICULTY));
    if (picked) {
      void startRound(picked.id, QUICK_PLAY_DIFFICULTY);
    }
  }, [startRound]);

  const handleStartSelectedRound = useCallback(() => {
    void startRound(selectedConfigId, selectedDifficulty);
  }, [selectedConfigId, selectedDifficulty, startRound]);

  const handleFinishRound = useCallback(
    async (answers: Answer[]) => {
      if (!activePlan) return;
      const result = await localGameClient.submitAnswers(
        activePlan.roundId,
        answers,
        settings.nickname,
      );
      setLastResult(result);
      setScreen('result');
    },
    [activePlan, settings.nickname],
  );

  const handlePlayAgain = useCallback(() => {
    const configId = activePlan?.configId ?? selectedConfigId;
    const difficulty = activePlan?.difficulty ?? selectedDifficulty;
    void startRound(configId, difficulty);
  }, [activePlan, selectedConfigId, selectedDifficulty, startRound]);

  return (
    <div className="app-root" data-testid="app-shell" data-theme={settings.theme}>
      {showDebugOverlay && <DebugOverlay />}
      <RotateHint dict={dict} />

      {screen === 'menu' && (
        <MenuScreen
          dict={dict}
          settings={settings}
          onToggleLocale={handleToggleLocale}
          onToggleTheme={handleToggleTheme}
          onChangeNickname={(nickname) => handleUpdateSettings({ nickname })}
          onQuickPlay={handleQuickPlay}
          onChooseTheme={() => setScreen('choose-theme')}
          onOpenLeaderboard={() => setScreen('leaderboard')}
          onOpenSettings={() => setScreen('settings')}
          onOpenPvp={() => setScreen('pvp')}
        />
      )}

      {screen === 'choose-theme' && (
        <ChooseThemeScreen
          dict={dict}
          locale={settings.locale}
          configs={roundConfigs}
          selectedConfigId={selectedConfigId}
          selectedDifficulty={selectedDifficulty}
          isPlayable={isConfigPlayable}
          onSelectConfig={setSelectedConfigId}
          onSelectDifficulty={setSelectedDifficulty}
          onStartRound={handleStartSelectedRound}
          onBackToMenu={() => setScreen('menu')}
        />
      )}

      {screen === 'game' && activePlan && (
        <GameScreen
          key={activePlan.roundId}
          dict={dict}
          settings={settings}
          plan={activePlan}
          onFinishRound={handleFinishRound}
          onQuitToMenu={() => setScreen('menu')}
        />
      )}

      {screen === 'result' && activePlan && lastResult && (
        <ResultScreen
          dict={dict}
          locale={settings.locale}
          playerId={settings.playerId}
          mapStyle={settings.mapStyle}
          plan={activePlan}
          result={lastResult}
          onPlayAgain={handlePlayAgain}
          onOtherMode={() => setScreen('choose-theme')}
          onBackToMenu={() => setScreen('menu')}
        />
      )}

      {screen === 'leaderboard' && (
        <LeaderboardScreen
          dict={dict}
          locale={settings.locale}
          playerId={settings.playerId}
          onBackToMenu={() => setScreen('menu')}
        />
      )}

      {screen === 'settings' && (
        <SettingsScreen
          dict={dict}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          onResetLocalData={handleResetLocalData}
          onBackToMenu={() => setScreen('menu')}
        />
      )}

      {screen === 'pvp' && (
        <PvpScreen
          dict={dict}
          onBackToMenu={() => setScreen('menu')}
        />
      )}
    </div>
  );
}
