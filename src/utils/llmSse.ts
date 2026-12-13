/**
 * Чтение SSE-потока провайдера: чистые парсеры кадров и обход потока.
 *
 * Вынесено из `llmClient` по шву «что пришло в кадре» ↔ «что с этим делает
 * транспорт»: у каждого провайдера своя форма кадра, и держать её рядом с
 * ретраями и таймаутами незачем. Парсеры чистые (кадр → смысл), поэтому
 * проверяются на фикстурах без сети.
 *
 * Кадр описывает **смысл**, а не поля вендора: `delta` — кусок текста ответа,
 * `usage` — сырые токены (нормализуются здесь же), `heartbeat` — модели
 * «думают», но текста пока нет, `done` — провайдер закрыл ответ.
 */

import { asArray, asRecord, asString, readPath } from './jsonValue';

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  /** Токены, обслуженные из кэша провайдера (если провайдер их сообщает). */
  cachedPromptTokens?: number;
}

/** Смысл одного SSE-кадра — то, что транспорт умеет обработать. */
interface SseFrame {
  /** Кусок текста ответа. */
  delta?: string;
  /** Сырые токены кадра: нормализация — здесь, в `normalizeUsage`. */
  usage?: unknown;
  /** Сигнал живости без текста: reasoning-кадр, `ping`, пустой keep-alive. */
  heartbeat?: boolean;
  /** Провайдер закрыл ответ (`finish_reason`, `message_stop`). */
  done?: boolean;
  /** Ошибка внутри потока — обрывает вызов (ретрай работает как обычно). */
  error?: string;
}

export type SseFrameParser = (raw: unknown) => SseFrame;

/** Сырой usage провайдера: разные вендоры называют поля по-разному. */
interface RawUsage {
  promptTokens?: number;
  prompt_tokens?: number;
  input_tokens?: number;
  promptTokenCount?: number;
  completionTokens?: number;
  completion_tokens?: number;
  output_tokens?: number;
  candidatesTokenCount?: number;
  totalTokens?: number;
  total_tokens?: number;
  totalTokenCount?: number;
  cached_tokens?: number;
  cache_read_input_tokens?: number;
  cachedContentTokenCount?: number;
  prompt_tokens_details?: { cached_tokens?: number };
}

/**
 * Нормализация токенов: OpenAI, Anthropic (`input_tokens`/`output_tokens`) и
 * Gemini (`promptTokenCount`/…) говорят об одном и том же разными словами.
 * Все нули — это «провайдер ещё не сообщил», а не «ноль токенов».
 */
export function normalizeUsage(usage: unknown): TokenUsage | undefined {
  if (!usage) return undefined;
  const raw = usage as RawUsage;
  const promptTokens =
    Number(raw.promptTokens ?? raw.prompt_tokens ?? raw.input_tokens ?? raw.promptTokenCount ?? 0) || 0;
  const completionTokens =
    Number(
      raw.completionTokens ?? raw.completion_tokens ?? raw.output_tokens ?? raw.candidatesTokenCount ?? 0
    ) || 0;
  const totalTokens =
    Number(raw.totalTokens ?? raw.total_tokens ?? raw.totalTokenCount ?? 0) ||
    promptTokens + completionTokens;
  const cachedPromptTokens =
    Number(
      raw.prompt_tokens_details?.cached_tokens ??
        raw.cached_tokens ??
        raw.cache_read_input_tokens ??
        raw.cachedContentTokenCount ??
        0
    ) || undefined;
  if (!promptTokens && !completionTokens && !totalTokens) return undefined;
  return { promptTokens, completionTokens, totalTokens, cachedPromptTokens };
}

/**
 * Слияние частичных usage-кадров: Anthropic присылает вход в `message_start`,
 * а выход — в `message_delta`, Gemini — накопленный итог в каждом кадре.
 * Берём максимум по каждому полю: частичные кадры только дополняют друг друга.
 */
export function mergeUsage(
  previous: TokenUsage | undefined,
  next: TokenUsage | undefined
): TokenUsage | undefined {
  if (!next) return previous;
  if (!previous) return next;
  const promptTokens = Math.max(previous.promptTokens, next.promptTokens);
  const completionTokens = Math.max(previous.completionTokens, next.completionTokens);
  return {
    promptTokens,
    completionTokens,
    totalTokens: Math.max(previous.totalTokens, next.totalTokens, promptTokens + completionTokens),
    cachedPromptTokens: next.cachedPromptTokens ?? previous.cachedPromptTokens,
  };
}

/** Текст ошибки из кадра: строка, `{ message }` или `{ error: { message } }`. */
function streamErrorText(value: unknown): string {
  const message = asString(readPath(value, ['message'])) || asString(value);
  return message || 'Провайдер сообщил об ошибке в потоке ответа.';
}

/** OpenAI и все совместимые: `choices[].delta.content`, usage в последнем кадре. */
export function parseOpenAiFrame(raw: unknown): SseFrame {
  const obj = asRecord(raw);
  if (!obj) return {};
  if (obj.error) return { error: streamErrorText(obj.error) };

  const choice = asRecord(asArray(obj.choices)[0]);
  const delta = asRecord(choice?.delta);
  const frame: SseFrame = {};

  const text = asString(delta?.content);
  if (text) frame.delta = text;
  // Reasoning-кадр: текст «размышления» в ответ не идёт, но он доказывает, что
  // соединение живо — иначе idle-таймаут обрывал бы размышляющую модель.
  if (asString(delta?.reasoning_content) || asString(delta?.reasoning)) frame.heartbeat = true;
  if (choice?.finish_reason) frame.done = true;
  if (obj.usage) frame.usage = obj.usage;
  return frame;
}

/** Anthropic Messages API: `content_block_delta`, `message_start/stop`, `ping`. */
export function parseAnthropicFrame(raw: unknown): SseFrame {
  const obj = asRecord(raw);
  if (!obj) return {};

  switch (asString(obj.type)) {
    case 'content_block_delta': {
      const text = asString(readPath(obj, ['delta', 'text']));
      return text ? { delta: text } : {};
    }
    case 'message_start': {
      const usage = readPath(obj, ['message', 'usage']);
      return usage ? { usage } : {};
    }
    case 'message_delta':
      return obj.usage ? { usage: obj.usage } : {};
    case 'message_stop':
      return { done: true };
    case 'ping':
      return { heartbeat: true };
    case 'error':
      return { error: streamErrorText(obj.error) };
    default:
      return {};
  }
}

/** Gemini `:streamGenerateContent?alt=sse`: `candidates[].content.parts[].text`. */
export function parseGeminiFrame(raw: unknown): SseFrame {
  const obj = asRecord(raw);
  if (!obj) return {};
  if (obj.error) return { error: streamErrorText(obj.error) };

  const parts = asArray(readPath(obj, ['candidates', 0, 'content', 'parts']));
  const text = parts.map(part => asString(readPath(part, ['text']))).join('');
  const frame: SseFrame = {};
  if (text) frame.delta = text;
  if (readPath(obj, ['candidates', 0, 'finishReason'])) frame.done = true;
  const usage = asRecord(readPath(obj, ['usageMetadata']));
  if (usage) frame.usage = usage;
  return frame;
}

/** Колбэки транспорта на кадры: текст, токены и признак живости. */
export interface SseHandlers {
  onDelta?: (delta: string) => void;
  onUsage?: (usage: TokenUsage) => void;
  onHeartbeat?: () => void;
}

interface SseResult {
  text: string;
  usage?: TokenUsage;
}

/**
 * Читает поток кадров целиком: накопленный текст и токены — в результате,
 * дельты и живость — в колбэках.
 *
 * Хвост без завершающего `\n` обрабатывается: провайдеры не всегда ставят
 * перевод строки после последнего кадра, и потеря хвоста обрывала текст главы
 * на середине.
 */
export async function readSseStream(
  body: ReadableStream<Uint8Array>,
  parseFrame: SseFrameParser,
  handlers: SseHandlers = {}
): Promise<SseResult> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let usage: TokenUsage | undefined;
  let finished = false;

  const processLine = (line: string) => {
    if (finished) return;
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return;
    const payload = trimmed.slice(5).trim();
    if (!payload) return;
    if (payload === '[DONE]') {
      finished = true;
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(payload);
    } catch {
      // Комментарий/служебная строка потока — не кадр ответа.
      return;
    }

    const frame = parseFrame(parsed);
    if (frame.error) throw new Error(frame.error);
    if (frame.heartbeat) handlers.onHeartbeat?.();
    if (frame.delta) {
      text += frame.delta;
      handlers.onDelta?.(frame.delta);
    }
    if (frame.usage) {
      usage = mergeUsage(usage, normalizeUsage(frame.usage));
      if (usage) handlers.onUsage?.(usage);
    }
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) processLine(line);
      if (finished) break;
    }
    if (!finished) {
      buffer += decoder.decode();
      for (const line of buffer.split('\n')) processLine(line);
    }
  } finally {
    if (finished) {
      // `[DONE]` — поток ещё может быть открыт: закрываем его, а не читаем дальше.
      await reader.cancel().catch(() => {});
    }
  }

  return { text, usage };
}
