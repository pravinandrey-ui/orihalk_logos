import { getExternalChat, isChatLink } from '../data/externalChats';
import { useEmbeddedChatStore } from '../stores/useEmbeddedChatStore';
import { useSettingsStore } from '../stores/useSettingsStore';
import type { ChatOpenMode } from '../types/chat';
import { resolveChatOpenMode } from './chatOpenMode';
import { getDesktopChatBridge } from './desktopChat';
import { showError, showInfo } from './toast';

export interface OpenExternalChatOptions {
  /** Промпт этапа, который панель предложит скопировать. */
  prompt?: string;
  /** Разовая замена настройки (меню «Открыть в браузере/приложении»). */
  forceMode?: ChatOpenMode | null;
}

/**
 * Единственная точка открытия внешнего чата: настройка решает, показать
 * встроенную панель или уйти в системный браузер. Все кнопки и ссылки должны
 * идти сюда, иначе режим снова начнёт обходиться.
 */
export async function openExternalChat(
  chatId: string,
  options: OpenExternalChatOptions = {}
): Promise<boolean> {
  const chat = getExternalChat(chatId);
  if (!isChatLink(chat)) {
    showError('Этот чат открывается только на телефоне или в мессенджере.');
    return false;
  }

  const mode = resolveChatOpenMode(
    useSettingsStore.getState().chatOpenMode,
    options.forceMode
  );
  if (mode === 'internal') {
    return useEmbeddedChatStore.getState().open(chatId, options.prompt);
  }

  const bridge = getDesktopChatBridge();
  if (!bridge) {
    window.open(chat.url, '_blank', 'noopener,noreferrer');
    return true;
  }

  const result = await bridge.chat.openExternal(chatId);
  if (result.ok) return true;
  showError(result.reason || 'Не удалось открыть системный браузер.');
  try {
    await navigator.clipboard.writeText(chat.url);
    showInfo(`Ссылка на ${chat.name} скопирована`);
  } catch {
    /* буфер может быть недоступен — ошибка уже показана */
  }
  return false;
}
