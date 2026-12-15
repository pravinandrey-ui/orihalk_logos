/**
 * Разбор ответов и SSE-потока.
 *
 * Нормализация обычного ответа к `{ text, usage }` и преобразование провайдерского потока в единый формат: `data: { delta }` / `data: { usage }` / `data: [DONE]`.
 */

import { asArray, asNumber, asRecord, asString, readPath } from '../../src/utils/jsonValue';
import type { Provider, StreamChunk, TokenUsage, UpstreamResult } from './types';

/** usage OpenAI-совместимого ответа: имена полей — snake_case. */
export function openAiUsage(root: Record<string, unknown> | null): TokenUsage | undefined {
  const usage = asRecord(root?.usage);
  if (!usage) return undefined;
  const promptTokens = asNumber(usage.prompt_tokens);
  const completionTokens = asNumber(usage.completion_tokens);
  return {
    promptTokens,
    completionTokens,
    totalTokens: asNumber(usage.total_tokens) || promptTokens + completionTokens,
  };
}

export function parseNonStream(provider: Provider, data: unknown): UpstreamResult {
  const root = asRecord(data);
  switch (provider) {
    case 'openai':
    case 'deepseek':
    case 'openrouter':
    case 'opencodeGo': {
      const text = asString(readPath(root, ['choices', 0, 'message', 'content']));
      return { text, usage: openAiUsage(root) };
    }

    case 'anthropic': {
      const text = asArray(root?.content)
        .map(block => asString(readPath(block, ['text'])))
        .join('');
      const usage = asRecord(root?.usage);
      return {
        text,
        usage: usage
          ? {
              promptTokens: asNumber(usage.input_tokens),
              completionTokens: asNumber(usage.output_tokens),
              totalTokens: asNumber(usage.input_tokens) + asNumber(usage.output_tokens),
            }
          : undefined,
      };
    }

    case 'gemini': {
      const text = asArray(readPath(root, ['candidates', 0, 'content', 'parts']))
        .map(part => asString(readPath(part, ['text'])))
        .join('');
      const usage = asRecord(root?.usageMetadata);
      return {
        text,
        usage: usage
          ? {
              promptTokens: asNumber(usage.promptTokenCount),
              completionTokens: asNumber(usage.candidatesTokenCount),
              totalTokens: asNumber(usage.totalTokenCount),
            }
          : undefined,
      };
    }

    default:
      // Неизвестный провайдер раньше молча возвращал `undefined` в обход типа.
      // Теперь отказ громкий: пустой текст и запись в серверный лог.
      console.error(`[llm-proxy] parseNonStream: неизвестный провайдер ${String(provider)}`);
      return { text: '', usage: undefined };
  }
}

/** Число токенов из чужого payload'а — только если оно действительно число. */
export function tokenCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function extractStreamChunk(provider: Provider, obj: unknown): StreamChunk {
  const root = asRecord(obj);
  switch (provider) {
    case 'openai':
    case 'deepseek':
    case 'openrouter':
    case 'opencodeGo': {
      const choice = asRecord(asArray(root?.choices)[0]);
      const delta = asRecord(choice?.delta);
      const rawDelta = delta?.content ?? readPath(choice, ['message', 'content']);
      // Размышляющие модели (deepseek-reasoner и др.) сначала отдают
      // reasoning_content, а content пуст — пробрасываем как отдельный heartbeat.
      const rawReasoning =
        typeof delta?.reasoning_content === 'string'
          ? delta.reasoning_content
          : typeof delta?.reasoning === 'string'
          ? delta.reasoning
          : undefined;
      const usage = asRecord(root?.usage);
      return {
        // Пустая строка, а не `undefined`: у reasoning-моделей кадр приходит без
        // content, и потребитель отличает «текста нет» от «поля не было».
        delta: asString(rawDelta),
        reasoning: rawReasoning,
        promptTokens: tokenCount(usage?.prompt_tokens),
        completionTokens: tokenCount(usage?.completion_tokens),
        totalTokens: tokenCount(usage?.total_tokens),
      };
    }

    case 'anthropic': {
      const type = root?.type;
      if (type === 'content_block_delta') {
        return { delta: asString(readPath(root, ['delta', 'text'])) || undefined };
      }
      if (type === 'message_start') {
        return { promptTokens: tokenCount(readPath(root, ['message', 'usage', 'input_tokens'])) };
      }
      if (type === 'message_delta') {
        return { completionTokens: tokenCount(readPath(root, ['usage', 'output_tokens'])) };
      }
      return {};
    }

    case 'gemini': {
      const delta = asArray(readPath(root, ['candidates', 0, 'content', 'parts']))
        .map(part => asString(readPath(part, ['text'])))
        .join('');
      const usage = asRecord(root?.usageMetadata);
      return {
        delta: delta || undefined,
        promptTokens: tokenCount(usage?.promptTokenCount),
        completionTokens: tokenCount(usage?.candidatesTokenCount),
        totalTokens: tokenCount(usage?.totalTokenCount),
      };
    }

    default:
      // Неизвестный провайдер: раньше это был тихий `undefined` в обход типа.
      console.error(`[llm-proxy] extractStreamChunk: неизвестный провайдер ${String(provider)}`);
      return {};
  }
}

/**
 * Преобразует SSE-поток провайдера в единый поток:
 *   data: {"delta":"..."}
 *   data: {"reasoning":"..."}   (heartbeat «размышления», в текст не подмешивается)
 *   data: {"heartbeat":true}    (keep-alive/пустой апдейт — только сигнал живости)
 *   data: {"usage":{...}}       (один раз в конце, если провайдер передал usage)
 *   data: [DONE]
 */
export function transformUpstreamStream(
  provider: Provider,
  upstream: ReadableStream<Uint8Array>
): ReadableStream<Uint8Array> {
  const reader = upstream.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();

  let buffer = '';
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  let hasUsage = false;
  let goFinished = false;
  let retryable = true;

  const processLine = (line: string): string => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return '';
    const payload = trimmed.slice(5).trim();
    if (!payload) return '';
    if (payload === '[DONE]') {
      goFinished = true;
      return '';
    }

    let obj: unknown;
    try {
      obj = JSON.parse(payload);
    } catch {
      return '';
    }

    const error = asRecord(obj)?.error;
    if (error) {
      const message = asString(error) || asString(asRecord(error)?.message);
      throw new Error(message || `Ошибка потока ${provider}`);
    }
    if (provider === 'opencodeGo') {
      const reason = asString(asRecord(asArray(asRecord(obj)?.choices)[0])?.finish_reason);
      if (reason && reason !== 'stop') {
        retryable = false;
        // `length` — не сбой: текст уже пришёл, а «Мастер прозы» умеет
        // дозапрашивать продолжение с последнего абзаца. Фатален только
        // содержательный обрыв (фильтр, отказ).
        if (reason !== 'length') throw new Error(`OpenCode Go: ответ не завершён (${reason}).`);
      }
      // `length` тоже завершает поток штатно: провайдер может не прислать `[DONE]`
      // после финального кадра с причиной. Без этого длинная глава считалась
      // «оборванной» и уходила в повторный платный вызов.
      if (reason === 'stop' || reason === 'length') goFinished = true;
    }
    const chunk = extractStreamChunk(provider, obj);
    let out = '';
    if (chunk.reasoning) {
      out += `data: ${JSON.stringify({ reasoning: chunk.reasoning })}\n\n`;
    }
    if (chunk.delta) {
      out += `data: ${JSON.stringify({ delta: chunk.delta })}\n\n`;
    }
    if (chunk.promptTokens != null) {
      promptTokens = chunk.promptTokens;
      hasUsage = true;
    }
    if (chunk.completionTokens != null) {
      completionTokens = chunk.completionTokens;
      hasUsage = true;
    }
    if (chunk.totalTokens != null) {
      totalTokens = chunk.totalTokens;
      hasUsage = true;
    }
    return out;
  };

  const processLines = (lines: string[]): string => {
    let out = '';
    for (const line of lines) out += processLine(line);
    return out;
  };

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();

        if (done) {
          // Флаш хвостового буфера: провайдер мог прислать последний `data:`-фрагмент
          // без завершающего перевода строки — раньше он терялся (глава обрывалась).
          buffer += decoder.decode();
          const tail = processLines(buffer.split('\n'));
          buffer = '';
          if (provider === 'opencodeGo' && !goFinished) {
            throw new Error('OpenCode Go: поток оборвался до завершения ответа.');
          }
          if (tail) controller.enqueue(encoder.encode(tail));

          if (hasUsage) {
            const usage: TokenUsage = {
              promptTokens,
              completionTokens,
              totalTokens: totalTokens || promptTokens + completionTokens,
            };
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ usage })}\n\n`));
          }
          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
          return;
        }

        const hadBytes = !!value && value.length > 0;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        const out = processLines(lines);
        if (out) {
          controller.enqueue(encoder.encode(out));
        } else if (hadBytes) {
          // Апстрим прислал байты без контента (keep-alive-комментарий, пустой
          // апдейт, только usage). Прокидываем heartbeat, чтобы клиент не считал
          // долгую паузу разрывом и продлевал idle-таймаут.
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ heartbeat: true })}\n\n`));
        }
      } catch (e) {
        void reader.cancel().catch(() => {});
        const message = e instanceof Error ? e.message : String(e);
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: message, retryable })}\n\n`));
        controller.close();
      }
    },
    cancel() {
      try {
        void reader.cancel();
      } catch {
        /* ignore */
      }
    },
  });
}

/* ------------------------------------------------------------------ */
/* Модели провайдеров                                                  */
/* ------------------------------------------------------------------ */
