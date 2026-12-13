import { getString, setString } from './localStore';
import { STORAGE_KEYS } from './storageKeys';
import { presetChatBrowserProfile } from './chatUaProfiles';

/**
 * Представление встроенного браузера на устройстве.
 *
 * Профиль — привычка устройства, а не книга: он не едет в бэкап и не меняет
 * данные произведения. Хранится одной JSON-записью `chatId → профиль`.
 */
export type ChatUaPreset = 'windows' | 'mac' | 'system' | 'custom';

export interface ChatBrowserProfile {
  preset: ChatUaPreset;
  /** Только для `preset: 'custom'`; для остальных main собирает UA из Chromium. */
  userAgent: string;
  platform: string;
  languages: string[];
  locale: string;
  timezone: string;
  screenWidth: number;
  screenHeight: number;
  availWidth: number;
  availHeight: number;
  colorDepth: number;
  pixelRatio: number;
  hardwareConcurrency: number;
  deviceMemory: number;
  webglVendor: string;
  webglRenderer: string;
  doNotTrack: boolean;
}

export const CHAT_UA_PRESET_LABELS: Record<ChatUaPreset, string> = {
  windows: 'Windows 11 · Chrome',
  mac: 'macOS · Chrome',
  system: 'Как в системе',
  custom: 'Свой user-agent',
};

/** Рекомендованный профиль: типичный Windows-браузер с русской локалью. */
export function defaultChatBrowserProfile(): ChatBrowserProfile {
  return presetChatBrowserProfile('windows');
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, Math.round(numeric)));
}

function pickString(value: unknown, fallback: string, max = 300): string {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : fallback;
}

/** Терпимое чтение профиля: чужие/битые поля заменяются дефолтом. */
export function normalizeChatBrowserProfile(value: unknown): ChatBrowserProfile {
  if (!value || typeof value !== 'object') return defaultChatBrowserProfile();
  const raw = value as Record<string, unknown>;
  const preset: ChatUaPreset =
    raw.preset === 'mac' || raw.preset === 'system' || raw.preset === 'custom'
      ? raw.preset
      : 'windows';
  // Основа — полный профиль той же ОС: иначе сохранённый mac без какого-нибудь
  // поля унаследует Windows-значения и паспорт снова станет противоречивым.
  const base = preset === 'mac' ? presetChatBrowserProfile('mac') : defaultChatBrowserProfile();
  const languages = Array.isArray(raw.languages)
    ? raw.languages.filter((item): item is string => typeof item === 'string' && !!item.trim()).slice(0, 8)
    : base.languages;
  return {
    preset,
    userAgent: typeof raw.userAgent === 'string' ? raw.userAgent.slice(0, 500) : '',
    platform: pickString(raw.platform, base.platform, 40),
    languages: languages.length > 0 ? languages : base.languages,
    locale: pickString(raw.locale, base.locale, 20),
    timezone: pickString(raw.timezone, base.timezone, 60),
    screenWidth: clampInt(raw.screenWidth, 800, 5120, base.screenWidth),
    screenHeight: clampInt(raw.screenHeight, 600, 2880, base.screenHeight),
    availWidth: clampInt(raw.availWidth, 800, 5120, base.availWidth),
    availHeight: clampInt(raw.availHeight, 600, 2880, base.availHeight),
    colorDepth: clampInt(raw.colorDepth, 16, 48, base.colorDepth),
    pixelRatio: clampInt(raw.pixelRatio, 1, 3, base.pixelRatio),
    hardwareConcurrency: clampInt(raw.hardwareConcurrency, 2, 32, base.hardwareConcurrency),
    deviceMemory: clampInt(raw.deviceMemory, 2, 64, base.deviceMemory),
    webglVendor: pickString(raw.webglVendor, base.webglVendor, 120),
    webglRenderer: pickString(raw.webglRenderer, base.webglRenderer, 240),
    doNotTrack: raw.doNotTrack === true,
  };
}

type ProfilesMap = Record<string, ChatBrowserProfile>;

function readProfiles(): ProfilesMap {
  const raw = getString(STORAGE_KEYS.chatBrowserProfiles);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: ProfilesMap = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!id) continue;
      result[id] = normalizeChatBrowserProfile(value);
    }
    return result;
  } catch {
    return {};
  }
}

function writeProfiles(profiles: ProfilesMap): void {
  setString(STORAGE_KEYS.chatBrowserProfiles, JSON.stringify(profiles));
}

/** Профиль чата; нет записи — рекомендованный Windows-профиль. */
export function getChatBrowserProfile(chatId: string): ChatBrowserProfile {
  return readProfiles()[chatId] ?? defaultChatBrowserProfile();
}

export function saveChatBrowserProfile(chatId: string, profile: ChatBrowserProfile): void {
  writeProfiles({ ...readProfiles(), [chatId]: normalizeChatBrowserProfile(profile) });
}

export function getChatBrowserProfiles(): ProfilesMap {
  return readProfiles();
}

/** «Применить ко всем»: одна запись на каждый известный id. */
export function applyChatBrowserProfileToAll(ids: readonly string[], profile: ChatBrowserProfile): void {
  const next = readProfiles();
  for (const id of ids) next[id] = normalizeChatBrowserProfile(profile);
  writeProfiles(next);
}

export function forgetChatBrowserProfile(chatId: string): void {
  const next = readProfiles();
  delete next[chatId];
  writeProfiles(next);
}
