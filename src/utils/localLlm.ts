import type { ProviderConfig } from '../types/api';

/**
 * Локальная LLM: Ollama, LM Studio, llama.cpp, vLLM и любой OpenAI-совместимый
 * сервер на `localhost` или в приватной сети.
 *
 * Адрес хранится в `ProviderConfig.baseUrl`. Помощники ниже приводят его к
 * каноническому виду и собирают эндпоинты: чат — OpenAI-совместимый
 * `/v1/chat/completions`, список моделей — `/v1/models` с откатом на `/api/tags`
 * (Ollama).
 */

/** Адрес Ollama по умолчанию — самый частый локальный сервер. */
export const LOCAL_LLM_DEFAULT_BASE = 'http://localhost:11434';

/** Подсказки для поля ввода адреса. */
export const LOCAL_LLM_SUGGESTED_BASES = [
  'http://localhost:11434',
  'http://localhost:1234/v1',
  'http://127.0.0.1:8080/v1',
];

/** База без хвостовых слэшей. */
export function normalizeLocalBase(value: string | undefined): string {
  return (value ?? '').trim().replace(/\/+$/, '');
}

/** Корень сервера: `http://host:1234/v1` → `http://host:1234`. */
function localRoot(base: string): string {
  const clean = normalizeLocalBase(base);
  return /\/v\d+$/.test(clean) ? clean.replace(/\/v\d+$/, '') : clean;
}

/** База конфига с фолбэком на адрес Ollama. */
export function resolveLocalBase(config: Pick<ProviderConfig, 'baseUrl'>): string {
  return normalizeLocalBase(config.baseUrl) || LOCAL_LLM_DEFAULT_BASE;
}

/** Эндпоинт чата OpenAI-совместимого сервера. */
export function localChatEndpoint(base: string): string {
  return `${localRoot(base)}/v1/chat/completions`;
}

/** Кандидаты эндпоинтов списка моделей: OpenAI-совместимый и Ollama. */
export function localModelEndpoints(base: string): Array<{ url: string; kind: 'openai' | 'ollama' }> {
  const root = localRoot(base);
  return [
    { url: `${root}/v1/models`, kind: 'openai' },
    { url: `${root}/api/tags`, kind: 'ollama' },
  ];
}

/** Локальный хост — браузер не считает его mixed content. */
function isLoopbackHost(host: string): boolean {
  const h = host.toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '::1' || h.endsWith('.localhost');
}

/**
 * Предупреждение о mixed content: страница по HTTPS не может обратиться к
 * `http://` адресу вне localhost — браузер заблокирует запрос.
 */
export function mixedContentWarning(base: string): string | null {
  if (typeof window === 'undefined') return null;
  if (window.location.protocol !== 'https:') return null;
  const clean = normalizeLocalBase(base);
  if (!clean.startsWith('http://')) return null;
  let host: string;
  try {
    host = new URL(clean).hostname;
  } catch {
    return null;
  }
  if (isLoopbackHost(host)) return null;
  return 'Приложение открыто по HTTPS, а локальный сервер — по HTTP: браузер заблокирует такой запрос. Откройте приложение по HTTP или настройте HTTPS на локальном сервере.';
}
