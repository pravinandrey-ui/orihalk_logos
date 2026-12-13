import { findChatIdByHref } from './externalChatLinks';
import type { OrihalkDesktopBridge } from '../types/desktop';

/** Настольный мост или `null`, если приложение открыто в браузере. */
export function getDesktopChatBridge(): OrihalkDesktopBridge | null {
  if (typeof window === 'undefined') return null;
  return window.orihalkDesktop ?? null;
}

/**
 * Один перехватчик на всё приложение: ссылки «Открыть Qwen Chat» живут в
 * десятке диалогов, и дублировать обработчик в каждом — значит однажды забыть.
 * В браузере моста нет, поэтому перехватчик не ставится и ссылки работают как
 * обычные.
 */
export function installDesktopChatLinkInterceptor(onOpen: (chatId: string) => void): void {
  if (typeof document === 'undefined' || !getDesktopChatBridge()) return;
  document.addEventListener(
    'click',
    event => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest('a[href]');
      if (!(anchor instanceof HTMLAnchorElement)) return;
      const chatId = findChatIdByHref(anchor.href);
      if (!chatId) return;
      event.preventDefault();
      event.stopPropagation();
      onOpen(chatId);
    },
    true
  );
}
