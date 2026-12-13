import type { ChatOpenMode } from '../types/chat';
import type { OrihalkDesktopBridge } from '../types/desktop';

export const CHAT_DOCK_MIN_WIDTH = 360;
export const CHAT_DOCK_MAX_WIDTH = 640;
export const CHAT_DOCK_DEFAULT_WIDTH = 480;

/** Внутренний режим возможен только в настольной оболочке. */
export function isDesktopChatRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as Window & { orihalkDesktop?: OrihalkDesktopBridge }).orihalkDesktop);
}

/** Терпимое чтение режима: всё, кроме явного `external`, — internal. */
export function normalizeChatOpenMode(value: unknown): ChatOpenMode {
  return value === 'external' ? 'external' : 'internal';
}

/** Дефолт платформы: desktop — внутри, браузер — снаружи. */
export function defaultChatOpenMode(): ChatOpenMode {
  return isDesktopChatRuntime() ? 'internal' : 'external';
}

/** Итоговый режим: разовое переопределение сильнее настройки. */
export function resolveChatOpenMode(
  preference: ChatOpenMode | undefined,
  forceMode?: ChatOpenMode | null
): ChatOpenMode {
  if (!isDesktopChatRuntime()) return 'external';
  if (forceMode === 'internal' || forceMode === 'external') return forceMode;
  return normalizeChatOpenMode(preference);
}

/** Ширина дока: целое число в допустимых пределах. */
export function clampChatDockWidth(value: unknown): number {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? value : CHAT_DOCK_DEFAULT_WIDTH;
  return Math.min(CHAT_DOCK_MAX_WIDTH, Math.max(CHAT_DOCK_MIN_WIDTH, Math.round(numeric)));
}
