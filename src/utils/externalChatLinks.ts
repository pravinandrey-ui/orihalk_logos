/**
 * Сопоставление ссылки с записью реестра внешних чатов.
 *
 * Нужно для одного перехватчика в desktop: любая ссылка «Открыть Qwen Chat»
 * из любого диалога открывает встроенное окно, а не системный браузер.
 * В браузере перехватчик не ставится.
 */
import { EXTERNAL_CHATS, isChatLink } from '../data/externalChats';

function normalizePath(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, '');
  return trimmed || '/';
}

/** id чата, если ссылка ведёт на его страницу (та же origin и путь). */
export function findChatIdByHref(href: string): string | null {
  let target: URL;
  try {
    target = new URL(href);
  } catch {
    return null;
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') return null;

  const targetPath = normalizePath(target.pathname);
  const chat = EXTERNAL_CHATS.find(item => {
    if (!isChatLink(item)) return false;
    try {
      const url = new URL(item.url);
      if (url.origin !== target.origin) return false;
      const path = normalizePath(url.pathname);
      if (path === '/') return true;
      return targetPath === path || targetPath.startsWith(`${path}/`);
    } catch {
      return false;
    }
  });
  return chat?.id ?? null;
}
