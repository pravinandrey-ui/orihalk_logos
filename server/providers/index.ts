/**
 * Адаптер провайдеров LLM. Работает в любом окружении с Web API
 * (Vercel Edge Functions, Node >= 18, Vite dev middleware).
 *
 * Задачи модуля:
 *   - собрать upstream-запрос к провайдеру (OpenAI-совместимые, Anthropic, Gemini);
 *   - нормализовать обычный ответ к { text, usage };
 *   - преобразовать SSE-поток провайдера в единый формат: data: { delta } / data: { usage } / data: [DONE].
 *
 * Устройство — по швам ответственности, а не в одном файле:
 *   `types`    — форма данных (запрос, ответ, окружение прокси);
 *   `registry` — кто есть кто: провайдеры, переменные с ключами, разрешённые адреса;
 *   `messages` — раскладка сообщений по диалектам провайдеров;
 *   `request`  — сборка upstream-запроса (чат и список моделей);
 *   `response` — разбор обычного ответа и SSE-потока;
 *   `errors`   — сетевые сбои, HTTP-ответы прокси и безопасный fetch;
 *   `security` — ключи, origin и лимиты (прокси открыт в интернет);
 *   `handlers` — сами обработчики HTTP.
 *
 * Публичный API — ровно перечисленное ниже; внутренние помощники модулей
 * наружу не выходят.
 */

export type { DiagnosticsReport, HostProbe } from './handlers';

export type {
  Provider,
  ProxyEnv,
  ProxyLLMRequest,
  ProxyMessage,
  StreamChunk,
  TokenUsage,
  UpstreamRequest,
  UpstreamResult,
} from './types';

export type { NetworkErrorCode, NetworkErrorInfo } from './errors';

export {
  PROVIDERS,
  PROVIDER_ENV_KEYS,
  PROVIDER_ORIGINS,
  detectProxyUrl,
  isCanonicalEndpoint,
  isProvider,
} from './registry';

export { buildModelsRequest, buildUpstreamRequest } from './request';

export { extractStreamChunk, parseNonStream, transformUpstreamStream } from './response';

export {
  DEFAULT_HEADERS_TIMEOUT_MS,
  classifyNetworkError,
  describeHttpError,
  fetchUpstream,
  resolveHeadersTimeoutMs,
} from './errors';

export {
  isAuthenticatedProxyRequest,
  resolveApiKey,
  resolveRateLimitConfig,
  sanitizeClientKey,
  serverKeysAllowed,
} from './security';

export {
  handleDiagnose,
  handleHealth,
  handleLLM,
  handleModels,
} from './handlers';
