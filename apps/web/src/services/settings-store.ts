// Хранилище пользовательских настроек в localStorage (D10, D12, D14)
// и долгоживущей cookie идентичности игрока (D47).
// Устойчиво к битому JSON и невалидным полям.

import type {
  Locale,
  MapPaletteName,
  MapStyle,
  ProjectionName,
  ThemeMode,
  UserSettings,
} from '@geo/shared';

export const SETTINGS_STORAGE_KEY = 'geo_quiz_settings_v1';
export const ACTIVE_ROUNDS_STORAGE_KEY = 'geo_quiz_active_rounds_v1';
export const LEADERBOARD_STORAGE_KEY = 'geo_quiz_leaderboard_v1';
export const EVENTS_STORAGE_KEY = 'geo_quiz_events_v1';
export const PLAYER_COOKIE_NAME = 'geodarts_player';
// Chrome ограничивает срок cookie 400 днями; при каждом визите срок обновляется.
export const PLAYER_COOKIE_MAX_AGE_SEC = 400 * 24 * 60 * 60;

const VALID_LOCALES: readonly Locale[] = ['ru', 'en'];
const VALID_THEMES: readonly ThemeMode[] = ['dark', 'light'];
const VALID_PROJECTIONS: readonly ProjectionName[] = [
  'naturalEarth1',
  'equirectangular',
  'robinson',
];
const VALID_PALETTES: readonly MapPaletteName[] = [
  'midnight',
  'emerald',
  'amber',
  'paper',
  'arctic',
];

export const DEFAULT_MAP_STYLE: MapStyle = {
  projection: 'naturalEarth1',
  palette: 'midnight',
};

const FUNNY_NICKNAMES: Record<Locale, readonly string[]> = {
  ru: [
    'Выхухоль',
    'Игуана',
    'Тушканчик',
    'Капибара',
    'Енот',
    'Ленивец',
    'Утконос',
    'Аксолотль',
    'Квокка',
    'Нарвал',
    'Ламантин',
    'Дикобраз',
    'Сурикат',
    'Тапир',
  ],
  en: [
    'Desman',
    'Iguana',
    'Jerboa',
    'Capybara',
    'Raccoon',
    'Sloth',
    'Platypus',
    'Axolotl',
    'Quokka',
    'Narwhal',
    'Manatee',
    'Porcupine',
    'Meerkat',
    'Tapir',
  ],
};

export function pickFunnyNickname(locale: Locale): string {
  const names = FUNNY_NICKNAMES[locale];
  const index = Math.floor(Math.random() * names.length);
  return names[index] ?? names[0]!;
}

function isPlaceholderNickname(nickname: string): boolean {
  return nickname.length === 0 || nickname === 'Player';
}

function generatePlayerId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `player-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof localStorage !== 'undefined') {
      return localStorage;
    }
  } catch {
    // Доступ к localStorage может быть заблокирован в приватном режиме
  }
  return null;
}

function sanitizeMapStyle(raw: unknown): MapStyle {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_MAP_STYLE };
  }
  const obj = raw as Record<string, unknown>;
  const projection = VALID_PROJECTIONS.includes(obj.projection as ProjectionName)
    ? (obj.projection as ProjectionName)
    : DEFAULT_MAP_STYLE.projection;
  const palette = VALID_PALETTES.includes(obj.palette as MapPaletteName)
    ? (obj.palette as MapPaletteName)
    : DEFAULT_MAP_STYLE.palette;

  return { projection, palette };
}

// Язык по умолчанию (D28): английский, но русский, если браузер русскоязычный.
// Сохранённый выбор игрока всегда важнее (см. sanitizeSettings).
export function detectDefaultLocale(): Locale {
  try {
    if (typeof navigator === 'undefined') return 'en';
    const primary = navigator.language || navigator.languages?.[0] || '';
    return primary.toLowerCase().startsWith('ru') ? 'ru' : 'en';
  } catch {
    return 'en';
  }
}

function sanitizeSettings(raw: unknown, fallbackPlayerId?: string): UserSettings {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};

  const locale: Locale = VALID_LOCALES.includes(obj.locale as Locale)
    ? (obj.locale as Locale)
    : detectDefaultLocale();

  const theme: ThemeMode = VALID_THEMES.includes(obj.theme as ThemeMode)
    ? (obj.theme as ThemeMode)
    : 'dark';

  const rawNickname = typeof obj.nickname === 'string' ? obj.nickname.trim() : '';
  const nickname = isPlaceholderNickname(rawNickname)
    ? pickFunnyNickname(locale)
    : rawNickname.slice(0, 32);

  const rawPlayerId = typeof obj.playerId === 'string' ? obj.playerId.trim() : '';
  const playerId =
    rawPlayerId.length > 0 ? rawPlayerId : (fallbackPlayerId ?? generatePlayerId());

  const mapStyle = sanitizeMapStyle(obj.mapStyle);

  return {
    locale,
    theme,
    nickname,
    playerId,
    mapStyle,
  };
}

function writeSettingsToStorage(settings: UserSettings): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Игнорируем переполнение квоты или запрет записи
  }
}

interface PlayerCookie {
  playerId: string;
  nickname: string;
}

function readPlayerCookie(): PlayerCookie | null {
  try {
    if (typeof document === 'undefined') return null;
    const prefix = `${PLAYER_COOKIE_NAME}=`;
    const found = document.cookie.split('; ').find((part) => part.startsWith(prefix));
    if (!found) return null;
    const parsed: unknown = JSON.parse(decodeURIComponent(found.slice(prefix.length)));
    if (!parsed || typeof parsed !== 'object') return null;
    const obj = parsed as Record<string, unknown>;
    const playerId = typeof obj.playerId === 'string' ? obj.playerId.trim() : '';
    const nickname = typeof obj.nickname === 'string' ? obj.nickname.trim() : '';
    if (!playerId) return null;
    return { playerId, nickname };
  } catch {
    return null;
  }
}

function writePlayerCookie(settings: UserSettings): void {
  try {
    if (typeof document === 'undefined') return;
    const payload = encodeURIComponent(
      JSON.stringify({ playerId: settings.playerId, nickname: settings.nickname }),
    );
    const secure =
      typeof location !== 'undefined' && location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${PLAYER_COOKIE_NAME}=${payload}; Max-Age=${PLAYER_COOKIE_MAX_AGE_SEC}; Path=/; SameSite=Lax${secure}`;
  } catch {
    // Cookie может быть запрещена браузером
  }
}

function persistSettings(settings: UserSettings): void {
  writeSettingsToStorage(settings);
  writePlayerCookie(settings);
}

function mergeCookieIdentity(raw: unknown): unknown {
  const cookie = readPlayerCookie();
  if (!cookie) return raw;
  const obj = raw && typeof raw === 'object' ? { ...(raw as Record<string, unknown>) } : {};
  const storedId = typeof obj.playerId === 'string' ? obj.playerId.trim() : '';
  const storedNick = typeof obj.nickname === 'string' ? obj.nickname.trim() : '';
  if (!storedId) obj.playerId = cookie.playerId;
  if (isPlaceholderNickname(storedNick) && cookie.nickname) obj.nickname = cookie.nickname;
  return obj;
}

export function loadSettings(): UserSettings {
  const storage = getStorage();
  if (!storage) {
    const defaults = sanitizeSettings(mergeCookieIdentity({}));
    persistSettings(defaults);
    return defaults;
  }

  try {
    const raw = storage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) {
      const defaults = sanitizeSettings(mergeCookieIdentity({}));
      persistSettings(defaults);
      return defaults;
    }

    const parsed: unknown = JSON.parse(raw);
    const sanitized = sanitizeSettings(mergeCookieIdentity(parsed));
    persistSettings(sanitized);
    return sanitized;
  } catch {
    const defaults = sanitizeSettings(mergeCookieIdentity({}));
    persistSettings(defaults);
    return defaults;
  }
}

export function saveSettings(patch: Partial<UserSettings>): UserSettings {
  const current = loadSettings();
  const merged = {
    ...current,
    ...patch,
    mapStyle: patch.mapStyle
      ? { ...current.mapStyle, ...patch.mapStyle }
      : current.mapStyle,
  };
  const next = sanitizeSettings(merged, current.playerId);
  persistSettings(next);
  return next;
}

export function resetAllLocalData(): void {
  const storage = getStorage();
  if (storage) {
    try {
      storage.removeItem(SETTINGS_STORAGE_KEY);
      storage.removeItem(ACTIVE_ROUNDS_STORAGE_KEY);
      storage.removeItem(LEADERBOARD_STORAGE_KEY);
      storage.removeItem(EVENTS_STORAGE_KEY);
    } catch {
      // Игнорируем ошибки очистки
    }
  }
  try {
    if (typeof document !== 'undefined') {
      document.cookie = `${PLAYER_COOKIE_NAME}=; Max-Age=0; Path=/`;
    }
  } catch {
    // Игнорируем ошибки очистки cookie
  }
}
