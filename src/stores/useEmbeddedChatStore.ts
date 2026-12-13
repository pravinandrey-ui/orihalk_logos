import { create } from 'zustand';
import { getDesktopChatBridge } from '../utils/desktopChat';
import { showError } from '../utils/toast';
import { setString } from '../utils/localStore';
import { STORAGE_KEYS } from '../utils/storageKeys';
import { setLastCustomChatUrl } from '../utils/uiPrefs';
import { getChatBrowserProfile } from '../utils/chatBrowserProfile';
import { CUSTOM_CHAT_ID } from '../data/externalChats';

/**
 * Один встроенный чат на приложение: правая колонка в раскладке, а
 * `WebContentsView` живёт в main и позиционируется по её плейсхолдеру.
 *
 * `expanded` — док развёрнут; свёрнутый вид оставляет узкий рейл, view скрыт.
 * `prompt` — снимок промпта этапа для кнопки «Скопировать промпт».
 */
interface EmbeddedChatState {
  chatId: string | null;
  /** `true`, когда открыт custom-профиль (адрес не из реестра). */
  customUrl: string | null;
  prompt: string;
  expanded: boolean;
  open: (chatId: string, prompt?: string) => Promise<boolean>;
  openCustom: (url: string, prompt?: string) => Promise<boolean>;
  /** Переприменить профиль к открытому чату тем же путём, что и открытие. */
  applyProfile: () => Promise<boolean>;
  close: () => void;
  collapse: () => void;
  expand: () => void;
  setPrompt: (prompt: string) => void;
}

export const useEmbeddedChatStore = create<EmbeddedChatState>((set, get) => ({
  chatId: null,
  customUrl: null,
  prompt: '',
  expanded: true,

  open: async (chatId, prompt) => {
    const bridge = getDesktopChatBridge()?.chat;
    if (!bridge) return false;
    const previous = get().chatId;
    // Старый view уходит до создания нового: иначе оба занимают один плейсхолдер
    // и старый может перехватить bounds/состояние нового чата.
    if (previous && previous !== chatId) bridge.close(previous);
    const result = await bridge.open(chatId, getChatBrowserProfile(chatId));
    if (!result.ok) {
      showError(result.reason || 'Не удалось открыть встроенный чат.');
      // Предыдущий view уже закрыт — не держим его id в состоянии.
      if (previous && previous !== chatId) set({ chatId: null, customUrl: null });
      return false;
    }
    // Последний чат — привычка устройства: кнопка в рабочей зоне открывает его
    // после перезапуска, без повторного выбора.
    setString(STORAGE_KEYS.externalFavoriteChat, chatId);
    set({ chatId, customUrl: null, prompt: prompt ?? '', expanded: true });
    return true;
  },

  openCustom: async (url, prompt) => {
    const bridge = getDesktopChatBridge()?.chat;
    if (!bridge) return false;
    const previous = get().chatId;
    if (previous && previous !== CUSTOM_CHAT_ID) bridge.close(previous);
    const result = await bridge.openCustom(url, getChatBrowserProfile(CUSTOM_CHAT_ID));
    if (!result.ok) {
      showError(result.reason || 'Не удалось открыть свой адрес.');
      if (previous && previous !== CUSTOM_CHAT_ID) set({ chatId: null, customUrl: null });
      return false;
    }
    setString(STORAGE_KEYS.externalFavoriteChat, CUSTOM_CHAT_ID);
    setLastCustomChatUrl(url);
    set({ chatId: CUSTOM_CHAT_ID, customUrl: url, prompt: prompt ?? '', expanded: true });
    return true;
  },

  applyProfile: () => {
    const state = get();
    if (!state.chatId) return Promise.resolve(false);
    if (state.chatId === CUSTOM_CHAT_ID && state.customUrl) {
      return state.openCustom(state.customUrl, state.prompt);
    }
    return state.open(state.chatId, state.prompt);
  },

  close: () => {
    const chatId = get().chatId;
    if (chatId) getDesktopChatBridge()?.chat.close(chatId);
    set({ chatId: null, customUrl: null, prompt: '', expanded: true });
  },

  collapse: () => set({ expanded: false }),

  expand: () => set({ expanded: true }),

  setPrompt: prompt => set({ prompt }),
}));
