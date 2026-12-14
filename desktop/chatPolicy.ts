/**
 * Чистые правила встроенного окна чата: без импорта `electron`, чтобы
 * проверяться unit-тестами. Само окно живёт в `chatWindows.ts`.
 *
 * Встроенный чат — это отдельный Chromium-профиль на каждый сервис. Ссылку
 * берём только из реестра `src/data/externalChats`: renderer не может открыть
 * произвольный адрес, даже если его код скомпрометирован.
 */
import { CUSTOM_CHAT_ID, EXTERNAL_CHATS, isChatLink } from '../src/data/externalChats';

export const CHAT_PARTITION_PREFIX = 'persist:orihalk-chat-';
/** Профиль для адресов, которых нет в реестре: отдельный от сервисов. */
export { CUSTOM_CHAT_ID };
const MAX_PARTITION_ID = 40;

export interface ChatTarget {
  id: string;
  name: string;
  url: string;
}

/** Чат из реестра, который открывается как веб-страница. */
export function resolveChatTarget(chatId: string): ChatTarget | null {
  const chat = EXTERNAL_CHATS.find(item => item.id === chatId);
  if (!chat || !isChatLink(chat)) return null;
  return { id: chat.id, name: chat.name, url: chat.url };
}

/**
 * Имя постоянной партиции. `persist:` сохраняет cookies и логин между
 * запусками; суффикс — только безопасные символы, чтобы id из реестра не мог
 * сломать имя сессии.
 */
export function chatPartition(chatId: string): string {
  const safe = chatId
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, MAX_PARTITION_ID);
  if (!safe) throw new Error(`Некорректный id чата: ${chatId}`);
  return `${CHAT_PARTITION_PREFIX}${safe}`;
}

/**
 * Свой адрес: только https, без loopback и приватных сетей. HTTP не пускаем:
 * логин и cookies в браузере чата должны жить на защищённом origin.
 */
export function isAllowedCustomChatUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  if (isLoopbackHost(raw)) return false;
  const host = url.hostname.toLowerCase();
  // Частные диапазоны и служебные имена — тот же запрет, что у loopback.
  if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) return false;
  if (host.endsWith('.local') || host === '0.0.0.0') return false;
  return true;
}

/** Target для своего адреса: один общий custom-профиль. */
export function resolveCustomChatTarget(raw: string): ChatTarget | null {
  if (!isAllowedCustomChatUrl(raw)) return null;
  const url = new URL(raw);
  return { id: CUSTOM_CHAT_ID, name: url.hostname, url: url.toString() };
}

/** Навигация внутри окна чата: только http(s), без file/javascript/data. */
export function isAllowedChatNavigation(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  return url.protocol === 'http:' || url.protocol === 'https:';
}

function isLoopbackHost(raw: string): boolean {
  try {
    const host = new URL(raw).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  } catch {
    return true;
  }
}

/**
 * Всплывающие окна (вход через Google и т.п.) — только https и не на loopback:
 * иначе страница чата могла бы открыть окно к локальному API приложения.
 */
export function isAllowedChatPopup(raw: string): boolean {
  if (!isAllowedChatNavigation(raw)) return false;
  try {
    return new URL(raw).protocol === 'https:' && !isLoopbackHost(raw);
  } catch {
    return false;
  }
}

/** «Открыть в системном браузере» — только канонический http(s)-адрес. */
export function isAllowedExternalOpen(raw: string): boolean {
  return isAllowedChatNavigation(raw);
}

/**
 * Состояние встроенного чата для плашки: не только «загрузился/нет», но и
 * причина. Регион-бан и экран входа — не сетевой сбой: автору нужно разное
 * действие.
 */
export type ChatStatus = 'loading' | 'loaded' | 'login' | 'region-ban' | 'network' | 'error';

export interface ChatStatusInput {
  url?: string;
  title?: string;
  loading?: boolean;
  error?: string;
}

const NETWORK_CODES = /ERR_(INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|CONNECTION|TIMED_OUT|ADDRESS_UNREACHABLE|TUNNEL_CONNECTION_FAILED|PROXY)/i;
const REGION_CODES = /ERR_BLOCKED|451|403|region|geo|access denied/i;
const LOGIN_WORDS = /sign\s*in|log\s*in|login|auth|войти|вход|authorize/i;

export function classifyChatStatus(input: ChatStatusInput): ChatStatus {
  if (input.loading) return 'loading';
  const error = (input.error || '').trim();
  if (error) {
    if (NETWORK_CODES.test(error)) return 'network';
    if (REGION_CODES.test(error)) return 'region-ban';
    return 'error';
  }
  const url = (input.url || '').toLowerCase();
  const title = (input.title || '').toLowerCase();
  if (LOGIN_WORDS.test(url) || LOGIN_WORDS.test(title)) return 'login';
  return 'loaded';
}
