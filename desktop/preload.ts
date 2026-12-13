/**
 * Мост из окна приложения в main-процесс.
 *
 * Наружу отдаём: признак настольной сборки, встроенный чат (view + bounds),
 * экспериментальный Qwen-канал. URL выбирает main по реестру чатов, поэтому
 * renderer не может попросить открыть произвольный адрес.
 */
import { contextBridge, ipcRenderer } from 'electron';
import type { ChatBrowserProfile } from '../src/utils/chatBrowserProfile';

export interface DesktopChatOpenResult {
  ok: boolean;
  reason?: string;
}

export interface DesktopChatBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DesktopChatState {
  chatId: string;
  title: string;
  url: string;
  canGoBack: boolean;
  canGoForward: boolean;
  loading: boolean;
  visible: boolean;
}

export type DesktopChatAction = 'back' | 'forward' | 'reload' | 'external' | 'close';

export type QwenRunEvent =
  | { requestId: string; type: 'chunk'; text: string }
  | { requestId: string; type: 'done' }
  | { requestId: string; type: 'error'; message: string };

export interface QwenRunResult {
  ok: boolean;
  requestId?: string;
  reason?: string;
}

let chatStateListener: ((state: DesktopChatState) => void) | null = null;
let qwenListener: ((event: QwenRunEvent) => void) | null = null;

ipcRenderer.on('orihalk:chat-state', (_event, state: DesktopChatState) => {
  chatStateListener?.(state);
});

ipcRenderer.on('orihalk:qwen:event', (_event, payload: QwenRunEvent) => {
  qwenListener?.(payload);
});

const openChat = (chatId: string, profile?: ChatBrowserProfile): Promise<DesktopChatOpenResult> => {
  if (typeof chatId !== 'string' || !chatId.trim()) {
    return Promise.resolve({ ok: false, reason: 'Чат не выбран.' });
  }
  return ipcRenderer.invoke('orihalk:chat:open', chatId, profile) as Promise<DesktopChatOpenResult>;
};

const bridge = {
  isDesktop: true,
  openChat,
  chat: {
    open: openChat,
    openCustom: (url: string, profile?: ChatBrowserProfile): Promise<DesktopChatOpenResult> => {
      if (typeof url !== 'string' || !url.trim()) {
        return Promise.resolve({ ok: false, reason: 'Адрес не задан.' });
      }
      return ipcRenderer.invoke('orihalk:chat:open-custom', url, profile) as Promise<DesktopChatOpenResult>;
    },
    environment: (chatId: string): Promise<Record<string, unknown> | null> => {
      return ipcRenderer.invoke('orihalk:chat:environment', chatId) as Promise<Record<string, unknown> | null>;
    },
    profiles: (ids: string[]): Promise<Array<{ id: string; cookies: number }>> => {
      return ipcRenderer.invoke('orihalk:chat:profiles', ids) as Promise<Array<{ id: string; cookies: number }>>;
    },
    forget: (chatId: string): Promise<DesktopChatOpenResult> => {
      return ipcRenderer.invoke('orihalk:chat:forget', chatId) as Promise<DesktopChatOpenResult>;
    },
    forgetAll: (ids: string[]): Promise<DesktopChatOpenResult> => {
      return ipcRenderer.invoke('orihalk:chat:forget-all', ids) as Promise<DesktopChatOpenResult>;
    },
    navigate: (chatId: string, url: string): Promise<DesktopChatOpenResult> => {
      if (typeof chatId !== 'string' || typeof url !== 'string') {
        return Promise.resolve({ ok: false, reason: 'Некорректный адрес.' });
      }
      return ipcRenderer.invoke('orihalk:chat:navigate', chatId, url) as Promise<DesktopChatOpenResult>;
    },
    openExternal: (chatId: string): Promise<DesktopChatOpenResult> => {
      if (typeof chatId !== 'string' || !chatId.trim()) {
        return Promise.resolve({ ok: false, reason: 'Чат не выбран.' });
      }
      return ipcRenderer.invoke('orihalk:chat:external', chatId) as Promise<DesktopChatOpenResult>;
    },
    setBounds: (chatId: string, bounds: DesktopChatBounds) => {
      if (typeof chatId === 'string') ipcRenderer.send('orihalk:chat:bounds', chatId, bounds);
    },
    hide: (chatId: string) => {
      if (typeof chatId === 'string') ipcRenderer.send('orihalk:chat:hide', chatId);
    },
    close: (chatId: string) => {
      if (typeof chatId === 'string') ipcRenderer.send('orihalk:chat:close', chatId);
    },
    action: (chatId: string, action: DesktopChatAction) => {
      if (typeof chatId === 'string') ipcRenderer.send('orihalk:chat:action', chatId, action);
    },
    onState: (callback: ((state: DesktopChatState) => void) | null) => {
      chatStateListener = typeof callback === 'function' ? callback : null;
    },
  },
  qwen: {
    run: (prompt: string, requestId: string): Promise<QwenRunResult> => {
      if (typeof prompt !== 'string' || !prompt.trim()) {
        return Promise.resolve({ ok: false, reason: 'Промпт пуст.' });
      }
      if (typeof requestId !== 'string' || !requestId.trim()) {
        return Promise.resolve({ ok: false, reason: 'Не удалось создать запрос к Qwen.' });
      }
      return ipcRenderer.invoke('orihalk:qwen:run', prompt, requestId) as Promise<QwenRunResult>;
    },
    cancel: (requestId: string) => {
      if (typeof requestId === 'string') ipcRenderer.send('orihalk:qwen:cancel', requestId);
    },
    onEvent: (callback: ((event: QwenRunEvent) => void) | null) => {
      qwenListener = typeof callback === 'function' ? callback : null;
    },
  },
};

contextBridge.exposeInMainWorld('orihalkDesktop', bridge);
