/**
 * Контракты адаптера провайдеров.
 *
 * Типы запроса, ответа и окружения прокси. Ни одной функции — только форма данных, поэтому модуль импортируют все остальные слои адаптера.
 */

export type Provider =
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'deepseek'
  | 'openrouter'
  | 'opencodeGo';

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface UpstreamResult {
  text: string;
  usage?: TokenUsage;
}

export interface UpstreamRequest {
  url: string;
  headers: Record<string, string>;
  body: string;
}

export interface ProxyMessage {
  role: string;
  content: string;
  /** Стабильный (неизменяемый) блок — например, Библия и синопсис. */
  cacheStable?: boolean;
}

export interface ProxyLLMRequest {
  provider?: string;
  sessionId?: string;
  model?: string;
  customEndpoint?: string;
  systemPrompt?: string;
  userPrompt?: string;
  temperature?: number;
  maxTokens?: number;
  jsonMode?: boolean;
  stream?: boolean;
  /** Полный массив сообщений (переиспользование истории). Если задан — переопределяет пару system/user. */
  messages?: ProxyMessage[];
  /** Пометить стабильный системный блок как кэшируемый (Anthropic cache_control). */
  cacheStablePrefix?: boolean;
  /**
   * Стабильное начало user-промпта. Прокси обязан вести себя как прямой путь:
   * Anthropic получает второй content-блок с `cache_control`, остальные
   * провайдеры — обычный текст.
   */
  stableUserPrefix?: string;
}

export interface ProxyEnv {
  [key: string]: string | undefined;
}

export interface BuildOptions {
  allowPrivate?: boolean;
  /**
   * Разрешить произвольный пользовательский endpoint. Включается только когда
   * вызывающий прислал СВОЙ ключ (`x-provider-key`): тогда ключ — его, и редирект
   * на сторонний хост не компрометирует серверные секреты. С серверным ключом
   * опция должна быть false, чтобы ключ не утёк на чужой хост.
   */
  allowCustomEndpoint?: boolean;
}

export interface StreamChunk {
  delta?: string;
  /** Токены «размышления» (reasoning_content). Прокидываются как heartbeat, не как текст. */
  reasoning?: string;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}
