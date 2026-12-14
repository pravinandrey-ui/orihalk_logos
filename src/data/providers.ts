import type { LLMProvider } from '../types/api';

/**
 * Единственный источник порядка и названий источников ИИ.
 *
 * Порядок задавался в четырёх местах (стор настроек, метаданные каталога,
 * селектор модели этапа, мастер настройки) и разъезжался при каждой правке.
 * Теперь порядок — здесь, а потребители читают `PROVIDER_ORDER`.
 *
 * Приоритет отражает стоимость и доступность: сначала дешёвый DeepSeek, затем
 * локальная модель (бесплатна), затем бесплатные модели OpenRouter и платные
 * OpenAI / Gemini / Anthropic.
 */
export const PROVIDER_ORDER: LLMProvider[] = [
  'deepseek',
  'local',
  'openrouter',
  'opencodeGo',
  'openai',
  'gemini',
  'anthropic',
];

/** Подписи провайдеров для селектов: короткое имя и способ запуска. */
export const PROVIDER_LABELS: Record<LLMProvider, string> = {
  deepseek: 'DeepSeek',
  local: 'Локальная LLM (Ollama / LM Studio)',
  openrouter: 'OpenRouter',
  opencodeGo: 'OpenCode Go',
  openai: 'OpenAI',
  gemini: 'Google Gemini',
  anthropic: 'Anthropic (Claude)',
};

/** Совсем короткие подписи — чипы и маршруты этапов (там мало места). */
export const PROVIDER_SHORT_LABELS: Record<LLMProvider, string> = {
  deepseek: 'DeepSeek',
  local: 'Локальная',
  openrouter: 'OpenRouter',
  opencodeGo: 'OpenCode Go',
  openai: 'OpenAI',
  gemini: 'Gemini',
  anthropic: 'Anthropic',
};

/** Что нужно знать о провайдере, чтобы решить, можно ли открывать выбор модели. */
export interface ModelGateInput {
  provider: LLMProvider;
  /** Введённый (ещё не подтверждённый) ключ. */
  apiKey: string;
  /** Адрес локального сервера — для `local` вместо ключа. */
  baseUrl?: string;
  /** Источник ответил в этой сессии: ключ/адрес подтверждены. */
  verified: boolean;
}

/**
 * Гейт выбора модели: список источника открывается только после успешной
 * проверки. Локальному серверу ключ не нужен — ему нужен адрес.
 *
 * Гейт закрывает именно *выбор из источника*: действующая модель провайдера
 * остаётся рабочей, поэтому уже настроенный профиль не ломается. Правка ключа
 * или адреса снимает подтверждение — «проверено» относится к конкретному ключу.
 */
export function canSelectModel({ provider, apiKey, baseUrl, verified }: ModelGateInput): boolean {
  if (!verified) return false;
  if (provider === 'local') return Boolean((baseUrl ?? '').trim());
  return Boolean((apiKey ?? '').trim());
}
