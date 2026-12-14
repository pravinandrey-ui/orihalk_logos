export type LLMProvider =
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'deepseek'
  | 'openrouter'
  | 'opencodeGo'
  | 'local';

export interface ProviderConfig {
  apiKey: string;
  model: string;
  /** Полный URL шлюза вместо адреса провайдера по умолчанию (все провайдеры). */
  customEndpoint?: string;
  /**
   * База локального OpenAI-совместимого сервера (Ollama, LM Studio, vLLM).
   * Для провайдера `local` обязательна и используется вместо `customEndpoint`;
   * у остальных не задаётся.
   */
  baseUrl?: string;
  /**
   * Таймаут одного запроса в миллисекундах. Не задан — берётся дефолт
   * провайдера (`utils/modelTimeout.ts`): 5 минут для облака, 15 для локального.
   * Значение подбирается замером скорости в настройках, но правится вручную.
   */
  timeoutMs?: number;
}

export type ImageProvider = 'local' | 'openai' | 'custom';

export interface ImageProviderConfig extends ProviderConfig {
  /** База OpenAI-совместимого image endpoint'а; у local — адрес FLUX. */
  baseUrl?: string;
}

export interface ImageSettings {
  provider: ImageProvider;
  local: ImageProviderConfig;
  openai: ImageProviderConfig;
  custom: ImageProviderConfig;
}

export interface ApiSettings {
  openai: ProviderConfig;
  anthropic: ProviderConfig;
  gemini: ProviderConfig;
  deepseek: ProviderConfig;
  openrouter: ProviderConfig;
  opencodeGo: ProviderConfig;
  local: ProviderConfig;
  images: ImageSettings;
  defaultProvider: LLMProvider;
  fallbackProvider: LLMProvider | 'none';
}

type ChatRole = 'system' | 'user' | 'assistant';

export interface ChatMessage {
  role: ChatRole;
  content: string;
  /**
   * Стабильный (неизменяемый между вызовами) блок — например, Библия и синопсис.
   * Для Anthropic помечается cache_control: ephemeral; OpenAI-совместимые
   * провайдеры кэшируют такой префикс автоматически.
   */
  cacheStable?: boolean;
}

export interface CallLLMParams {
  provider?: LLMProvider;
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  maxTokens?: number;
  jsonMode?: boolean;
  /**
   * Полный массив сообщений. Если задан — переопределяет пару
   * systemPrompt/userPrompt (используется для кэша префикса и переиспользования
   * истории диалога).
   */
  messages?: ChatMessage[];
  /** Пометить стабильный системный блок как кэшируемый (Anthropic). */
  cacheStablePrefix?: boolean;
  /**
   * Стабильное начало user-промпта (ориентиры, стиль, аудитория). Anthropic
   * получает его вторым content-блоком с `cache_control` — второй cache
   * breakpoint; остальные провайдеры кэшируют префикс автоматически.
   */
  stableUserPrefix?: string;
  /** Оценка кэшированных prompt-токенов (для метрик экономии). */
  cachedPromptTokens?: number;
}
