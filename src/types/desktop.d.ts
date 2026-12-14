/**
 * Мост настольной оболочки. В браузере `window.orihalkDesktop` отсутствует —
 * интерфейс остаётся обычной веб-сборкой и открывает чат в новой вкладке.
 */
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
  /** Последняя ошибка загрузки: пустой view не должен выглядеть как «завис». */
  error?: string;
  /** Классификация состояния: загрузка, вход, регион-бан, сеть. */
  status?: 'loading' | 'loaded' | 'login' | 'region-ban' | 'network' | 'error';
}

export type DesktopChatAction = 'back' | 'forward' | 'reload' | 'external' | 'close';

export interface OrihalkChatBridge {
  open(chatId: string, profile?: ChatBrowserProfile): Promise<DesktopChatOpenResult>;
  openCustom(url: string, profile?: ChatBrowserProfile): Promise<DesktopChatOpenResult>;
  navigate(chatId: string, url: string): Promise<DesktopChatOpenResult>;
  environment(chatId: string): Promise<Record<string, unknown> | null>;
  profiles(ids: string[]): Promise<Array<{ id: string; cookies: number }>>;
  forget(chatId: string): Promise<DesktopChatOpenResult>;
  forgetAll(ids: string[]): Promise<DesktopChatOpenResult>;
  openExternal(chatId: string): Promise<DesktopChatOpenResult>;
  setBounds(chatId: string, bounds: DesktopChatBounds): void;
  hide(chatId: string): void;
  close(chatId: string): void;
  action(chatId: string, action: DesktopChatAction): void;
  onState(callback: ((state: DesktopChatState) => void) | null): void;
}

export type QwenRunEvent =
  | { requestId: string; type: 'chunk'; text: string }
  | { requestId: string; type: 'done' }
  | { requestId: string; type: 'error'; message: string };

export interface QwenRunResult {
  ok: boolean;
  requestId?: string;
  reason?: string;
}

export interface OrihalkQwenBridge {
  run(prompt: string, requestId: string): Promise<QwenRunResult>;
  cancel(requestId: string): void;
  onEvent(callback: ((event: QwenRunEvent) => void) | null): void;
}

export interface OrihalkDesktopBridge {
  readonly isDesktop: boolean;
  openChat(chatId: string): Promise<DesktopChatOpenResult>;
  readonly chat: OrihalkChatBridge;
  readonly qwen: OrihalkQwenBridge;
}

import type { ChatBrowserProfile } from '../utils/chatBrowserProfile';

declare global {
  interface Window {
    orihalkDesktop?: OrihalkDesktopBridge;
  }
}

export {};
