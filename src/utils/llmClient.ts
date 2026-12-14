import { CallLLMParams, LLMProvider, ProviderConfig } from '../types/api';
import { useApiStatsStore } from '../stores/useApiStatsStore';
import { getModelCapabilities } from '../data/modelCapabilities';
import { anthropicDefaultMaxOutput } from './anthropicMaxOutput';
import { classifyError } from './appError';
import { BRAND } from './brand';
import { asArray, asString, errorMessage, readPath } from './jsonValue';
import { localChatEndpoint, resolveLocalBase } from './localLlm';
import {
  anthropicMessages,
  anthropicSystemBlock,
  geminiCombinedText,
  openAIChatMessages,
  type AnthropicBody,
  type NormalizedParams,
  type OpenAiChatBody,
} from './llmRequestBodies';
import {
  normalizeUsage,
  parseAnthropicFrame,
  parseGeminiFrame,
  parseOpenAiFrame,
  readSseStream,
  type SseFrameParser,
  type SseHandlers,
  type TokenUsage,
} from './llmSse';
import { resolveIdleTimeoutMs, resolveProviderTimeoutMs } from './modelTimeout';
import { emptyResponseMessage, responseFormatMessage, timeoutErrorMessage } from '../data/errorMessages';
import { mirrorCallToRun } from './runCalls';
const MAX_RETRIES = 2; // максимум попыток (включая первую)
const RETRY_BASE_DELAY_MS = 700;
/** 429 — ограничение частоты: ждём дольше (5→10→20→40 с), а не 0,7 с. */
const RATE_LIMIT_RETRIES = 5;
const RATE_LIMIT_BASE_DELAY_MS = 5_000;
const RATE_LIMIT_MAX_DELAY_MS = 60_000;
/** Метка «пустой ответ» в `HttpError.code`: повторяем как сетевой, но без `status`. */
const EMPTY_RESPONSE_CODE = 'empty-response';

export type { TokenUsage } from './llmSse';

interface ProviderCallResult {
  text: string;
  usage?: TokenUsage;
}

interface ExecuteOptions {
  signal?: AbortSignal;
  onToken?: (chunk: string) => void;
  stream?: boolean;
  /** Идентификатор записи в сторе метрик: параллельные вызовы не должны путаться. */
  requestId?: string;
}

type ExecuteArg = AbortSignal | ExecuteOptions | undefined;

/* ------------------------------------------------------------------ */
/* Проверка доступности backend-прокси                                 */
/* ------------------------------------------------------------------ */
/*
 * Каталоги и чат Go используют встроенный прокси, когда он доступен.
 * У Go прямой запрос из браузера может не пройти проверку CORS.
 */

let proxyHealthPromise: Promise<boolean> | null = null;

export function resetProxyHealth(): void {
  proxyHealthPromise = null;
}

export function isProxyAvailable(): Promise<boolean> {
  if (!proxyHealthPromise) {
    proxyHealthPromise = (async () => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 2500);
        const res = await fetch('/api/health', { method: 'GET', signal: controller.signal });
        clearTimeout(timer);
        return res.ok;
      } catch {
        return false;
      }
    })();
  }
  return proxyHealthPromise;
}

/* ------------------------------------------------------------------ */
/* Вспомогательные                                                    */
/* ------------------------------------------------------------------ */

/**
 * Оценка токенов по тексту — **по верхней границе**, а не средняя.
 *
 * Смешанная оценка: кириллица плотнее по токенам, чем латиница. Для русского
 * текста один токен приходится примерно на 2.2 символа (БПЕ-токенизаторы режут
 * кириллицу мельче латиницы), поэтому длина / 2.2 — верхняя граница, а не
 * среднее значение; латиница считается как длина / 4.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  const cyrillic = (text.match(/[а-яё]/gi) || []).length;
  const other = Math.max(0, text.length - cyrillic);
  return Math.max(1, Math.round(cyrillic / 2.2 + other / 4));
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Запрос был отменен пользователем'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Запрос был отменен пользователем'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

interface HttpError extends Error {
  status?: number;
  retryAfterMs?: number;
  code?: string;
  hint?: string;
}

function httpError(message: string, status?: number, retryAfterMs?: number, code?: string, hint?: string): HttpError {
  const err = new Error(message) as HttpError;
  if (status != null) err.status = status;
  if (retryAfterMs != null) err.retryAfterMs = retryAfterMs;
  if (code) err.code = code;
  if (hint) err.hint = hint;
  return err;
}

/**
 * Ошибка лимита провайдера: HTTP 429/402, код `insufficient_quota` или текст
 * про quota/rate limit. Используется «умным» fallback этапа `auto` — при такой
 * ошибке этап предлагается выполнить бесплатно во внешнем чате.
 *
 * NB: не путать с одноимённой внутренней функцией в `utils/storage.ts` —
 * та отвечает за переполнение localStorage, домен другой.
 */
export function isQuotaError(error: unknown): boolean {
  // Единая классификация живёт в `appError`: домен отвечает только на вопрос
  // «предлагать ли внешний чат», а не «как назвать ошибку».
  return classifyError(error) === 'quota';
}

/** Человеческое и действенное сообщение о проблеме подключения. */
export function describeConnectionError(err: unknown): string {
  const e = err as HttpError | undefined;
  const message = e?.message || String(err);
  if (e?.hint && !message.includes(e.hint)) {
    return `${message} ${e.hint}`;
  }
  const lower = message.toLowerCase();
  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('load failed') ||
    lower.includes('network request failed')
  ) {
    return 'Не удалось установить соединение с провайдером (возможна блокировка CORS или отсутствие интернета). Попробуйте резервного провайдера OpenRouter.';
  }
  return message;
}

function parseRetryAfter(res: Response): number | undefined {
  const header = res.headers.get('retry-after');
  if (!header) return undefined;
  const seconds = Number(header);
  if (!Number.isNaN(seconds)) return Math.min(seconds * 1000, 30000);
  const date = Date.parse(header);
  if (!Number.isNaN(date)) return Math.max(0, Math.min(date - Date.now(), 30000));
  return undefined;
}

function isAbortError(err: unknown): boolean {
  const name = (err as { name?: string } | null)?.name;
  return name === 'AbortError' || name === 'TimeoutError';
}

function isRetryable(err: unknown): boolean {
  const e = err as HttpError;
  if (isAbortError(e)) return false;
  if (e?.code === 'incomplete-generation') return false;
  // Молчание провайдера — тот же класс сбоя, что сеть, и так же повторяемо.
  // `status` намеренно не подставляем: `classifyError` назвал бы пустоту «сетью».
  if (e?.code === EMPTY_RESPONSE_CODE) return true;
  const msg = e?.message || '';
  if (/прерван|отменен пользователем|отмен/i.test(msg)) return false;
  if (typeof e?.status === 'number') return e.status === 429 || e.status >= 500;
  // Нет статуса → сетевая ошибка → повторяем.
  // Явные 4xx (кроме 429) не повторяем.
  if (/HTTP 4\d\d/.test(msg) && !/HTTP 429/.test(msg)) return false;
  return true;
}

/**
 * Задержка перед повтором или `null`, если ошибка не повторяемая.
 * 429 — ограничение частоты: ждём 5→10→20→40→60 с (или `Retry-After`, если он
 * больше), а не 0,7 с; иначе весь прогон обрывается на первом лимите.
 */
export function retryDelayMs(error: unknown, attempt: number): number | null {
  if (!isRetryable(error)) return null;
  const retryAfter = (error as HttpError)?.retryAfterMs;
  if ((error as HttpError)?.status === 429) {
    const backoff = Math.min(RATE_LIMIT_MAX_DELAY_MS, RATE_LIMIT_BASE_DELAY_MS * Math.pow(2, attempt));
    return Math.max(typeof retryAfter === 'number' ? retryAfter : 0, backoff);
  }
  return typeof retryAfter === 'number' ? retryAfter : RETRY_BASE_DELAY_MS * Math.pow(2, attempt);
}

async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  signal: AbortSignal,
  attempts = MAX_RETRIES
): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn(i + 1);
    } catch (err) {
      lastError = err;
      const rateLimited = (err as HttpError)?.status === 429;
      const limit = rateLimited ? Math.max(attempts, RATE_LIMIT_RETRIES) : attempts;
      if (i === limit - 1 || !isRetryable(err) || signal.aborted) {
        throw err;
      }
      const delay = retryDelayMs(err, i) ?? RETRY_BASE_DELAY_MS;
      await sleep(delay, signal);
    }
  }
  throw lastError;
}

/* ------------------------------------------------------------------ */
/* Прямые вызовы провайдеров                                          */
/* ------------------------------------------------------------------ */

/**
 * Флаги потока в теле запроса. `stream_options` нужен OpenAI-совместимым:
 * без него провайдер не присылает usage в потоке, и токены пришлось бы оценивать.
 */
function withStreamFlags(body: OpenAiChatBody, stream?: SseHandlers): void {
  if (!stream) return;
  body.stream = true;
  body.stream_options = { include_usage: true };
}

/**
 * Чтение ответа: формат определяется по `content-type`, но **мягко**.
 *
 * Почему не по факту `stream: true`: часть прокси и локальных серверов
 * игнорирует флаг и отвечает обычным JSON, а некоторые OpenAI-совместимые шлюзы
 * объявляют `text/event-stream` и присылают тело JSON. Поэтому:
 *   - объявлен поток → читаем кадры (`readSseStream`);
 *   - не объявлен → читаем тело целиком и разбираем JSON (разбор провайдера
 *     приходит готовой функцией — поля у вендоров разные);
 *   - тело оказалось потоком без заголовка → разбираем кадры из того же текста;
 *   - ни то, ни другое → ошибка формата (`responseFormatMessage`), а не пустая
 *     строка, из-за которой прогон писал пустую главу и говорил «Готово».
 *
 * Пустое тело возвращает пустой текст: решение «это ошибка» принимает
 * `executeProviderCall`, где известно имя провайдера.
 */
async function readStreamedOrJson(
  response: Response,
  stream: SseHandlers | undefined,
  parseFrame: SseFrameParser,
  readJson: (raw: string) => ProviderCallResult
): Promise<ProviderCallResult> {
  const declaredStream = (response.headers.get('content-type') || '')
    .toLowerCase()
    .includes('text/event-stream');
  if (stream && response.body && declaredStream) {
    return readSseStream(response.body, parseFrame, stream);
  }

  const raw = await response.text();
  if (!raw.trim()) return { text: '' };
  try {
    return readJson(raw);
  } catch {
    // Объявлен JSON, а пришли кадры потока: читаем их из уже прочитанного тела.
    if (stream && raw.includes('data:')) {
      const body = new Response(raw).body;
      if (body) return readSseStream(body, parseFrame, stream);
    }
    throw new Error(responseFormatMessage());
  }
}

async function callOpenAI(
  config: ProviderConfig,
  params: NormalizedParams,
  signal: AbortSignal,
  stream?: SseHandlers
): Promise<ProviderCallResult> {
  const endpoint = config.customEndpoint || 'https://api.openai.com/v1/chat/completions';
  const body: OpenAiChatBody = {
    model: config.model || 'gpt-4o-mini',
    messages: openAIChatMessages(params),
  };
  // «Без лимита»: параметр не отправляем вовсе — провайдер возьмёт свой максимум.
  if (params.maxTokens != null) body.max_tokens = params.maxTokens;
  if (params.temperature != null) body.temperature = params.temperature;
  if (params.jsonMode) body.response_format = { type: 'json_object' };
  withStreamFlags(body, stream);

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey.trim()}` },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    const errText = await response.text();
    throw httpError(`OpenAI HTTP ${response.status}: ${errText}`, response.status, parseRetryAfter(response));
  }
  return readStreamedOrJson(response, stream, parseOpenAiFrame, raw => {
    const data: unknown = JSON.parse(raw);
    return {
      text: asString(readPath(data, ['choices', 0, 'message', 'content'])),
      usage: normalizeUsage(readPath(data, ['usage'])),
    };
  });
}

async function callAnthropic(
  config: ProviderConfig,
  params: NormalizedParams,
  signal: AbortSignal,
  stream?: SseHandlers
): Promise<ProviderCallResult> {
  const endpoint = config.customEndpoint || 'https://api.anthropic.com/v1/messages';
  const body: AnthropicBody = {
    model: config.model || 'claude-3-5-sonnet-20241022',
    system: anthropicSystemBlock(params),
    messages: anthropicMessages(params),
    // Anthropic требует max_tokens: без явного лимита берём модель-максимум.
    max_tokens: params.maxTokens ?? anthropicDefaultMaxOutput(config.model),
  };
  if (params.temperature != null) body.temperature = params.temperature;
  if (stream) body.stream = true;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': config.apiKey.trim(),
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    const errText = await response.text();
    throw httpError(`Anthropic HTTP ${response.status}: ${errText}`, response.status, parseRetryAfter(response));
  }
  return readStreamedOrJson(response, stream, parseAnthropicFrame, raw => {
    const data: unknown = JSON.parse(raw);
    const blocks = asArray(readPath(data, ['content']));
    return {
      text: blocks.map(block => asString(readPath(block, ['text']))).join(''),
      usage: normalizeUsage(readPath(data, ['usage'])),
    };
  });
}

async function callGemini(
  config: ProviderConfig,
  params: NormalizedParams,
  signal: AbortSignal,
  stream?: SseHandlers
): Promise<ProviderCallResult> {
  let cleanModel = (config.model || 'gemini-1.5-flash').trim();
  if (cleanModel.startsWith('models/')) cleanModel = cleanModel.replace(/^models\//, '');

  const base = `https://generativelanguage.googleapis.com/v1beta/models/${cleanModel}`;
  // Ключ уходит заголовком, а не в URL: query попадает в логи прокси, историю
  // браузера и Referer. У своего endpoint поток не запрашиваем: его формат
  // ответа неизвестен, и `alt=sse` мог бы вернуть не то, что ждёт парсер.
  const streaming = !!stream && !config.customEndpoint;
  const endpoint = config.customEndpoint
    ? config.customEndpoint
    : streaming
      ? `${base}:streamGenerateContent?alt=sse`
      : `${base}:generateContent`;

  const generationConfig: Record<string, number | string> = {};
  if (params.maxTokens != null) generationConfig.maxOutputTokens = params.maxTokens;
  if (params.temperature != null) generationConfig.temperature = params.temperature;
  if (params.jsonMode) generationConfig.responseMimeType = 'application/json';

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': config.apiKey.trim() },
    body: JSON.stringify({
      contents: [{ parts: [{ text: geminiCombinedText(params) }] }],
      generationConfig,
    }),
    signal,
  });
  if (!response.ok) {
    const errText = await response.text();
    let message = errText;
    try {
      const parsed = JSON.parse(errText);
      if (parsed.error?.message) message = parsed.error.message;
    } catch {
      /* keep raw */
    }
    throw httpError(`Google Gemini HTTP ${response.status}: ${message}`, response.status, parseRetryAfter(response));
  }
  // У своего адреса поток не запрашивается (`streaming` ложно): передаём
  // `undefined`, чтобы мягкое определение формата не разбирало чужой ответ
  // кадрами Gemini.
  return readStreamedOrJson(response, streaming ? stream : undefined, parseGeminiFrame, raw => {
    const data: unknown = JSON.parse(raw);
    const parts = asArray(readPath(data, ['candidates', 0, 'content', 'parts']));
    return {
      text: parts.map(part => asString(readPath(part, ['text']))).join(''),
      usage: normalizeUsage(readPath(data, ['usageMetadata'])),
    };
  });
}

async function callOpenAICompatible(
  config: ProviderConfig,
  params: NormalizedParams,
  signal: AbortSignal,
  endpointDefault: string,
  modelDefault: string,
  extraHeaders: Record<string, string> = {},
  stream?: SseHandlers
): Promise<ProviderCallResult> {
  const endpoint = config.customEndpoint || endpointDefault;
  const body: OpenAiChatBody = {
    model: config.model || modelDefault,
    messages: openAIChatMessages(params),
  };
  if (params.maxTokens != null) body.max_tokens = params.maxTokens;
  if (params.temperature != null) body.temperature = params.temperature;
  if (params.jsonMode) body.response_format = { type: 'json_object' };
  withStreamFlags(body, stream);

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey.trim()}`,
      ...extraHeaders,
    },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    const errText = await response.text();
    throw httpError(`HTTP ${response.status}: ${errText}`, response.status, parseRetryAfter(response));
  }
  return readStreamedOrJson(response, stream, parseOpenAiFrame, raw => {
    const data: unknown = JSON.parse(raw);
    return {
      text: asString(readPath(data, ['choices', 0, 'message', 'content'])),
      usage: normalizeUsage(readPath(data, ['usage'])),
    };
  });
}

// Один непрозрачный идентификатор на книгу в окне приложения, включая
// повторы и параллельные этапы. Название и локальный id книги не передаются.
const goSessions = new Map<string, string>();

function goSessionId(requestId?: string): string {
  const stats = useApiStatsStore.getState();
  const book = (requestId ? stats.activeRequests[requestId] : stats.activeRequest)?.bookId ?? '';
  const session = goSessions.get(book) ?? crypto.randomUUID();
  goSessions.set(book, session);
  return session;
}

async function callGoProxy(
  config: ProviderConfig,
  params: NormalizedParams,
  signal: AbortSignal,
  sessionId: string,
  stream?: SseHandlers
): Promise<ProviderCallResult> {
  const response = await fetch('/api/llm', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json', 'x-provider-key': config.apiKey.trim() },
    body: JSON.stringify({
      ...params,
      provider: 'opencodeGo',
      sessionId,
      model: config.model,
      customEndpoint: config.customEndpoint,
      stream: !!stream,
    }),
  });
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const message = asString(readPath(body, ['error'])) || `OpenCode Go HTTP ${response.status}`;
    throw httpError(message, response.status, parseRetryAfter(response), asString(readPath(body, ['code'])));
  }
  return readStreamedOrJson(response, stream, frame => {
    const error = asString(readPath(frame, ['error']));
    if (error && readPath(frame, ['retryable']) === false) {
      throw httpError(error, undefined, undefined, 'incomplete-generation');
    }
    return {
      delta: asString(readPath(frame, ['delta'])),
      heartbeat: !!(readPath(frame, ['heartbeat']) || readPath(frame, ['reasoning'])),
      usage: readPath(frame, ['usage']),
      error,
    };
  }, raw => {
    const data: unknown = JSON.parse(raw);
    return { text: asString(readPath(data, ['text'])), usage: normalizeUsage(readPath(data, ['usage'])) };
  });
}

async function callDirect(
  provider: LLMProvider,
  config: ProviderConfig,
  params: NormalizedParams,
  signal: AbortSignal,
  stream?: SseHandlers,
  requestId?: string
): Promise<ProviderCallResult> {
  switch (provider) {
    case 'openai':
      return callOpenAI(config, params, signal, stream);
    case 'anthropic':
      return callAnthropic(config, params, signal, stream);
    case 'gemini':
      return callGemini(config, params, signal, stream);
    case 'deepseek':
      return callOpenAICompatible(config, params, signal, 'https://api.deepseek.com/v1/chat/completions', 'deepseek-chat', {}, stream);
    case 'opencodeGo': {
      const sessionId = goSessionId(requestId);
      if (await isProxyAvailable()) return callGoProxy(config, params, signal, sessionId, stream);
      return callOpenAICompatible(
        config,
        params,
        signal,
        'https://opencode.ai/inference/go/openai/v1/chat/completions',
        'deepseek-v4.1-flash',
        { 'x-opencode-session': sessionId },
        stream
      );
    }
    case 'openrouter':
      return callOpenAICompatible(
        config,
        params,
        signal,
        'https://openrouter.ai/api/v1/chat/completions',
        'meta-llama/llama-3.3-70b-instruct:free',
        {
          'HTTP-Referer':
            typeof window !== 'undefined' ? window.location.origin : BRAND.attribution.referer,
          'X-Title': BRAND.attribution.title,
        },
        stream
      );
    case 'local': {
      // Локальный OpenAI-совместимый сервер: ключ не нужен, адрес — из `baseUrl`.
      if (!config.model.trim()) throw new Error('Для локального провайдера не выбрана модель.');
      const endpoint = localChatEndpoint(resolveLocalBase(config));
      return callOpenAICompatible(
        { ...config, customEndpoint: endpoint },
        params,
        signal,
        endpoint,
        config.model,
        {},
        stream
      );
    }
    default:
      throw new Error(`Неизвестный провайдер: ${provider}`);
  }
}

/* ------------------------------------------------------------------ */
/* Публичный API                                                      */
/* ------------------------------------------------------------------ */

export async function executeProviderCall(
  provider: LLMProvider,
  config: ProviderConfig,
  params: CallLLMParams,
  arg?: ExecuteArg
): Promise<string> {
  const options: ExecuteOptions =
    arg && typeof (arg as AbortSignal).aborted === 'boolean' && typeof (arg as AbortSignal).addEventListener === 'function'
      ? { signal: arg as AbortSignal }
      : ((arg as ExecuteOptions) || {});

  const externalSignal = options.signal;
  const requestId = options.requestId;
  const capabilities = getModelCapabilities(provider, config.model);
  const jsonMode = !!params.jsonMode && capabilities.supportsJsonMode;
  const temperature = capabilities.supportsTemperature ? params.temperature ?? 0.7 : undefined;
  // Без явного лимита max_tokens не отправляем («без лимита»).
  const maxTokens = params.maxTokens;
  // Стрим разрешён и для JSON-агентов: JSON собирается из накопленного текста,
  // а пользователь видит индикатор прогресса вместо «молчания».
  // У Go долгий непотоковый ответ не отдаёт заголовки до конца рассуждения.
  // Прокси успевает вернуть 504. Собираем поток даже для агентов без превью.
  const stream = !!options.stream || provider === 'opencodeGo';

  // Фиксируем полное описание запроса заранее — оно попадёт в журнал даже при сбое.
  useApiStatsStore.getState().attachRequestInfo({
    provider,
    model: config.model,
    systemPrompt: params.systemPrompt,
    userPrompt: params.userPrompt,
    messages: params.messages?.map(m => ({ role: m.role, content: m.content })),
    jsonMode,
    temperature,
    maxTokens,
    stream,
  }, requestId);

  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  // Лимит провайдера: облако — 5 минут, локальный — 15 (или своё из замера).
  const timeoutMs = resolveProviderTimeoutMs(provider, config);
  // Вторая граница — тишина в потоке. Общий лимит кадрами не снимается: иначе
  // бесконечно долгий поток жил бы вечно, а «модель думает» рвало бы главу.
  // `null` — сторож не взводится: локальную модель ограничивает общий лимит.
  const idleTimeoutMs = resolveIdleTimeoutMs(provider, config);
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let timeoutKind: 'overall' | 'idle' | null = null;

  const armTimeout = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timeoutKind = 'overall';
      timedOut = true;
      controller.abort();
    }, timeoutMs);
  };

  /** Кадр пришёл — соединение живо: отсчитываем тишину заново. */
  const armIdle = () => {
    if (!stream || idleTimeoutMs === null) return;
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      timeoutKind = 'idle';
      timedOut = true;
      controller.abort();
    }, idleTimeoutMs);
  };

  const clearIdle = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
  };

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      throw new Error('Запрос был отменен пользователем');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  // Накопленный ответ — сохраняем как тело записи даже при последующем сбое.
  let accumulated = '';
  const wrappedOnToken = options.onToken
    ? (chunk: string) => {
        // Точное накопление тела ответа остаётся синхронным: при сбое оно уйдёт
        // в запись журнала целиком. В стор — только батч через коалесцер:
        // текстовый поток обновляет превью и счётчик в `appendStreamChunk`,
        // JSON-ответ текста не показывает — учитываем лишь прогресс.
        accumulated += chunk;
        if (jsonMode) useApiStatsStore.getState().noteResponseChunk(chunk.length, requestId);
        options.onToken?.(chunk);
      }
    : undefined;

  // Поток: дельты идут в `onToken` по мере генерации, тишина продлевается
  // **любым** кадром — и текстом, и heartbeat: молчит соединение, а не модель,
  // поэтому «пришёл кадр» и есть признак жизни. Без потока ответ буферизуется,
  // и лимит остаётся общим.
  const streamHandlers: SseHandlers | undefined = stream
    ? {
        onDelta: chunk => {
          armIdle();
          wrappedOnToken?.(chunk);
        },
        onHeartbeat: armIdle,
      }
    : undefined;

  const runDirect = async (attempt: number): Promise<ProviderCallResult> => {
    // Повтор после сбоя начинает ответ заново: иначе половина прошлой попытки
    // осталась бы в накопленном тексте и в буфере превью.
    accumulated = '';
    if (options.stream) useApiStatsStore.getState().clearStream();
    // Лимит взводится **на попытку**, а не на весь вызов: худший случай — две
    // попытки, то есть 2 × лимит провайдера. Автор видит «Ожидание ответа» и
    // может прервать; прерывание обрывает и цикл повторов (`withRetry` смотрит
    // `signal.aborted`).
    armTimeout();
    armIdle();
    useApiStatsStore.getState().setPhase('awaiting', requestId);
    try {
      const direct = await callDirect(
        provider,
        config,
        {
          systemPrompt: params.systemPrompt,
          userPrompt: params.userPrompt,
          temperature: temperature as number,
          maxTokens,
          jsonMode,
          messages: params.messages,
          cacheStablePrefix: params.cacheStablePrefix,
          stableUserPrefix: params.stableUserPrefix,
        },
        controller.signal,
        streamHandlers,
        requestId
      );
      // Пустой поток — не результат, а сбойная попытка: проверка живёт здесь, а не
      // после `withRetry`, поэтому «молчащий» провайдер спрашивается ещё раз, а не
      // встаёт на первой пустоте. Сеть, 429 и 5xx повторялись так же.
      if (stream && !direct.text.trim()) {
        throw httpError(
          emptyResponseMessage(provider, attempt),
          undefined,
          undefined,
          EMPTY_RESPONSE_CODE
        );
      }
      // Без потока живой текст появляется один раз — целым ответом: превью всё
      // равно должно обновиться, даже если провайдер стрим не отдал.
      if (!stream && wrappedOnToken && direct.text) wrappedOnToken(direct.text);
      return direct;
    } finally {
      // Поток закрыт (или оборвался) — тишину больше не отслеживаем.
      clearIdle();
    }
  };

  try {
    // Ретраи остаются за `withRetry`, а пустой поток
    // считается сбойной попыткой там же (`runDirect`): журнал вызовов и
    // статистика видят ошибку провайдера, а не генерацию.
    const result = await withRetry(attempt => runDirect(attempt), controller.signal);

    const usage = result.usage;
    const promptSource =
      params.messages && params.messages.length > 0
        ? params.messages.map(m => m.content).join('\n')
        : `${params.systemPrompt}\n${params.userPrompt}`;
    const promptTokens = usage?.promptTokens || estimateTokens(promptSource);
    const completionTokens = usage?.completionTokens || estimateTokens(result.text);
    const totalTokens = usage?.totalTokens || promptTokens + completionTokens;
    const cachedPromptTokens = usage?.cachedPromptTokens ?? params.cachedPromptTokens ?? 0;

    // Активный запрос снимается в `finishRequest`, поэтому снимок берём до него:
    // из него собирается строка лога вызовов прогона (проекция, не запись).
    const stats = useApiStatsStore.getState();
    const closedRequest = requestId
      ? stats.activeRequests[requestId]
      : stats.activeRequest;
    useApiStatsStore
      .getState()
      .finishRequest(
        { promptTokens, completionTokens, totalTokens, cachedPromptTokens },
        result.text,
        requestId
      );
    mirrorCallToRun(closedRequest, 'success', totalTokens);
    // JSON-агенты достраивают фазы «Разбор»/«Готово» уже в раннере, после парсинга.
    if (!jsonMode) useApiStatsStore.getState().setPhase('done', requestId);

    return result.text;
  } catch (error: unknown) {
    const message = errorMessage(error, '');
    const isUserAborted = externalSignal?.aborted || message.includes('отменен пользователем');
    // Снимок до закрытия запроса: из него же собирается строка лога вызовов прогона.
    const stats = useApiStatsStore.getState();
    // Не подхватываем соседний запрос форка: журнал должен получить свой этап.
    const failedRequest = requestId
      ? stats.activeRequests[requestId]
      : stats.activeRequest;

    if (isAbortError(error) || message.includes('aborted')) {
      if (isUserAborted) {
        useApiStatsStore
          .getState()
          .failRequest('Запрос отменен пользователем', true, accumulated, requestId);
        mirrorCallToRun(failedRequest, 'aborted');
        throw new Error('Запрос был прерван пользователем.', { cause: error });
      }
      if (timedOut) {
        // В сообщении — та граница, которая сработала: тишина в потоке и общий
        // лимит требуют разных действий от автора. Сторож тишины взводится
        // только у облака, поэтому `null` здесь означает общий лимит.
        const timeoutMsg = timeoutErrorMessage(
          provider,
          timeoutKind === 'idle' && idleTimeoutMs ? idleTimeoutMs : timeoutMs
        );
        useApiStatsStore.getState().failRequest(timeoutMsg, false, accumulated, requestId);
        mirrorCallToRun(failedRequest, 'error');
        throw new Error(timeoutMsg, { cause: error });
      }
    }

    useApiStatsStore.getState().failRequest(message || 'Ошибка API', false, accumulated, requestId);
    mirrorCallToRun(failedRequest, 'error');
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
    clearIdle();
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}
