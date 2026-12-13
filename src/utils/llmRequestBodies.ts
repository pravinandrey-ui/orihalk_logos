/**
 * Тела исходящих запросов к провайдерам: нормализованные параметры вызова,
 * формы тел и сборка сообщений.
 *
 * Вынесено из `llmClient` по шву «что отправляем» ↔ «как обрабатываем ответ»:
 * у каждой ветки провайдера своя форма тела, и держать её рядом с ретраями и
 * разбором ответа незачем.
 */

import { ChatMessage } from '../types/api';

export interface NormalizedParams {
  systemPrompt: string;
  userPrompt: string;
  temperature: number;
  /** undefined = «без лимита» (для OpenAI-совместимых max_tokens не отправляется). */
  maxTokens?: number;
  jsonMode: boolean;
  /** Полный массив сообщений (кэш префикса / переиспользование истории). */
  messages?: ChatMessage[];
  /** Пометить стабильный системный блок как кэшируемый (Anthropic). */
  cacheStablePrefix?: boolean;
  /**
   * Стабильное начало user-промпта (ориентиры, стиль, аудитория). Anthropic
   * требует явный `cache_control` на границе префикса — это второй breakpoint,
   * который кэширует стиль книги даже при коротком system. OpenAI-совместимые
   * и Gemini живут без него: у них префиксный кэш автоматический, и порядок
   * блоков уже даёт выигрыш.
   */
  stableUserPrefix?: string;
}

/** Текстовый блок Anthropic с необязательной пометкой кэша. */
interface AnthropicTextBlock {
  type: 'text';
  text: string;
  cache_control?: { type: 'ephemeral' };
}

interface AnthropicMessage {
  role: 'user' | 'assistant';
  content: string | AnthropicTextBlock[];
}

/** Тело запроса OpenAI-совместимого провайдера (исходящий, наш собственный). */
export interface OpenAiChatBody {
  model: string;
  messages: Array<{ role: string; content: string }>;
  max_tokens?: number;
  temperature?: number;
  response_format?: { type: 'json_object' };
  /** Ответ потоком: тело читает `llmSse`, а не `response.json()`. */
  stream?: boolean;
  /** OpenAI-совместимые присылают токены только по этому флагу. */
  stream_options?: { include_usage: boolean };
}

/**
 * Тело запроса Anthropic: `system` — строка или блок с cache_control,
 * `messages[].content` — строка или массив текстовых блоков (второй breakpoint).
 */
export interface AnthropicBody {
  model: string;
  system: unknown;
  messages: AnthropicMessage[];
  max_tokens: number;
  temperature?: number;
  /** Ответ потоком: тело читает `llmSse`, а не `response.json()`. */
  stream?: boolean;
}

/** Собирает messages для OpenAI-совместимых провайдеров. */
export function openAIChatMessages(
  params: NormalizedParams
): Array<{ role: string; content: string }> {
  if (params.messages && params.messages.length > 0) {
    return params.messages.map(m => ({ role: m.role, content: m.content }));
  }
  return [
    { role: 'system', content: params.systemPrompt },
    { role: 'user', content: params.userPrompt },
  ];
}

/** Системный блок Anthropic: массив с cache_control для стабильного префикса. */
export function anthropicSystemBlock(params: NormalizedParams): unknown {
  if (params.cacheStablePrefix) {
    return [{ type: 'text', text: params.systemPrompt, cache_control: { type: 'ephemeral' } }];
  }
  return params.systemPrompt;
}

/**
 * Сообщения Anthropic (без system — он подаётся отдельно).
 *
 * При `stableUserPrefix` последнее user-сообщение режется на два content-блока:
 * стабильное начало с `cache_control: ephemeral` и остальное задание. Это
 * второй cache breakpoint — первый висит на system (`anthropicSystemBlock`).
 * Границу проверяем по факту (`startsWith`): если префикс посчитан для другого
 * агента или главы, разметка кэша просто не ставится — обещать кэш, которого
 * провайдер не увидит, хуже, чем не ставить пометку.
 */
export function anthropicMessages(params: NormalizedParams): AnthropicMessage[] {
  const base: AnthropicMessage[] =
    params.messages && params.messages.length > 0
      ? params.messages
          .filter(m => m.role !== 'system')
          .map(m => ({
            role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
            content: m.content,
          }))
      : [];

  const messages: AnthropicMessage[] =
    base.length > 0 ? base : [{ role: 'user', content: params.userPrompt }];

  const prefix = (params.stableUserPrefix || '').trim() ? params.stableUserPrefix! : '';
  if (!prefix) return messages;

  const lastIndex = messages.length - 1;
  const last = messages[lastIndex];
  if (last.role !== 'user' || typeof last.content !== 'string') return messages;
  if (!last.content.startsWith(prefix)) return messages;

  const rest = last.content.slice(prefix.length).replace(/^\n+/, '');
  const blocks: AnthropicTextBlock[] = [
    { type: 'text', text: prefix, cache_control: { type: 'ephemeral' } },
  ];
  if (rest) blocks.push({ type: 'text', text: rest });

  return [...messages.slice(0, lastIndex), { role: 'user', content: blocks }];
}

/** Gemini принимает один текстовый блок — склеиваем сообщения с ролевыми метками. */
export function geminiCombinedText(params: NormalizedParams): string {
  if (params.messages && params.messages.length > 0) {
    return params.messages
      .map(
        m =>
          `${m.role === 'system' ? '[SYSTEM]' : m.role === 'assistant' ? '[ASSISTANT]' : '[USER]'}\n${m.content}`
      )
      .join('\n\n');
  }
  return `${params.systemPrompt}\n\n${params.userPrompt}`;
}
