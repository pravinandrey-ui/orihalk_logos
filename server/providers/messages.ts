/**
 * Раскладка сообщений по диалектам провайдеров.
 *
 * Провайдеры по-разному понимают роли и системный промпт: OpenAI-совместимые берут массив messages, Anthropic — отдельный system и чередование ролей, Gemini — склеенный текст.
 */

import type { ProxyLLMRequest } from './types';

/** Сообщения OpenAI-совместимых провайдеров: req.messages важнее пары system/user. */
export function upstreamChatMessages(
  req: ProxyLLMRequest,
  systemPrompt: string,
  userPrompt: string
): Array<{ role: string; content: string }> {
  if (Array.isArray(req.messages) && req.messages.length > 0) {
    return req.messages.map(m => ({ role: m.role, content: m.content }));
  }
  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];
}

/** Системный блок Anthropic: массив с cache_control для стабильного префикса. */
export function upstreamAnthropicSystem(
  req: ProxyLLMRequest,
  systemPrompt: string
): unknown {
  if (req.cacheStablePrefix) {
    return [{ type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } }];
  }
  return systemPrompt;
}

/**
 * Сообщения Anthropic без system (он подаётся отдельно).
 *
 * `stableUserPrefix` режет последнее user-сообщение на два content-блока: начало
 * с `cache_control: ephemeral` и остальное задание. Прокси обязан повторять
 * прямой путь (`utils/llmRequestBodies.anthropicMessages`) — иначе через прокси
 * второй cache breakpoint молча терялся бы.
 */
export function upstreamAnthropicMessages(
  req: ProxyLLMRequest,
  userPrompt: string
): Array<{ role: string; content: unknown }> {
  const mapped =
    Array.isArray(req.messages) && req.messages.length > 0
      ? req.messages
          .filter(m => m.role !== 'system')
          .map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }))
      : [];
  const messages: Array<{ role: string; content: unknown }> =
    mapped.length > 0 ? mapped : [{ role: 'user', content: userPrompt }];

  const prefix = (req.stableUserPrefix || '').trim() ? req.stableUserPrefix! : '';
  if (!prefix) return messages;

  const last = messages[messages.length - 1];
  if (last.role !== 'user' || typeof last.content !== 'string') return messages;
  if (!last.content.startsWith(prefix)) return messages;

  const rest = last.content.slice(prefix.length).replace(/^\n+/, '');
  const blocks: Array<{ type: 'text'; text: string; cache_control?: { type: 'ephemeral' } }> = [
    { type: 'text', text: prefix, cache_control: { type: 'ephemeral' } },
  ];
  if (rest) blocks.push({ type: 'text', text: rest });

  return [...messages.slice(0, -1), { role: 'user', content: blocks }];
}

/** Gemini принимает один текстовый блок — склеиваем сообщения с ролевыми метками. */
export function upstreamGeminiText(req: ProxyLLMRequest, systemPrompt: string, userPrompt: string): string {
  if (Array.isArray(req.messages) && req.messages.length > 0) {
    return req.messages
      .map(
        m =>
          `${m.role === 'system' ? '[SYSTEM]' : m.role === 'assistant' ? '[ASSISTANT]' : '[USER]'}\n${m.content}`
      )
      .join('\n\n');
  }
  return `${systemPrompt}\n\n${userPrompt}`;
}
