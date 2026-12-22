/**
 * Прокси генератора изображений.
 *
 * Браузер не может ходить в локальный FLUX напрямую: сервер не отвечает на CORS
 * preflight (`OPTIONS` → 405). Поэтому тот же origin приложения проксирует
 * запрос, а ключ (если он нужен) остаётся в заголовке клиента и не попадает в
 * логи.
 *
 * Провайдеры намеренно простые: все говорят на OpenAI Images
 * (`POST /v1/images/generations`). Локальный FLUX — без ключа, OpenAI — с
 * ключом, «свой» — произвольный OpenAI-совместимый адрес.
 */
import { imageProviderInfo } from '../src/data/imageProviders';
import type { ImageProvider } from '../src/types/api';
import { jsonResponse } from './providers/errors';
import { isPrivateHost as isPrivateNetworkHost, normalizeHost } from './providers/registry';
import { verifyPublicEndpoint } from './providers/ssrf';

const DEFAULT_TIMEOUT_MS = 120_000;
/** Потолок размера изображения и JSON-ответа генератора. */
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_IMAGE_JSON_BYTES = 32 * 1024 * 1024;
const MAX_MODELS_JSON_BYTES = 4 * 1024 * 1024;

interface ImageRequest {
  provider?: ImageProvider;
  baseUrl?: string;
  model?: string;
  prompt?: string;
  negativePrompt?: string;
  size?: string;
  n?: number;
}

function isProvider(value: unknown): value is ImageProvider {
  return value === 'local' || value === 'openai' || value === 'custom';
}

function trimBase(value: string): string {
  return value.replace(/\/+$/, '');
}

function imageUrl(base: string): string {
  return /\/v1$/i.test(base)
    ? `${base}/images/generations`
    : `${base}/v1/images/generations`;
}

function modelsUrl(base: string): string {
  return /\/v1$/i.test(base) ? `${base}/models` : `${base}/v1/models`;
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Локальный адрес: только эта машина. Чужой хост в local-провайдере запрещён. */
function isLoopback(value: string): boolean {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

function resolveBase(body: ImageRequest): { provider: ImageProvider; base: string; model: string } {
  const provider = isProvider(body.provider) ? body.provider : 'local';
  const info = imageProviderInfo(provider);
  let base = trimBase((body.baseUrl || '').trim() || info.defaultBaseUrl);
  if (provider === 'local' && !isLoopback(base)) {
    throw new Error('Локальный провайдер изображений должен указывать на 127.0.0.1 или localhost.');
  }
  if (provider === 'openai' && !base) base = 'https://api.openai.com';
  if (!base || !isHttpUrl(base)) {
    throw new Error('Не задан корректный адрес генератора изображений.');
  }
  const model = (body.model || '').trim() || info.defaultModel;
  if (!model) throw new Error('Не задана модель генератора изображений.');
  return { provider, base, model };
}

function timeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms);
  }
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

/**
 * URL изображения из ответа генератора.
 *
 * Разрешаем только тот же origin провайдера или публичный https/http. Иначе
 * скомпрометированный/пользовательский генератор мог бы заставить сервер
 * скачать `169.254.169.254` или локальный порт и вернуть это клиенту.
 */
function isSafeDownloadUrl(raw: string, base: string): boolean {
  let url: URL;
  let provider: URL;
  try {
    url = new URL(raw);
    provider = new URL(base);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  if (url.origin === provider.origin) return true;
  const providerPrivate = isPrivateNetworkHost(normalizeHost(provider.hostname));
  if (providerPrivate) return false;
  return !isPrivateNetworkHost(normalizeHost(url.hostname));
}

async function readTextLimited(response: Response, maxBytes: number): Promise<string> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new Error('Ответ генератора слишком большой.');
  }
  if (!response.body) {
    const text = await response.text();
    if (text.length > maxBytes) throw new Error('Ответ генератора слишком большой.');
    return text;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let received = 0;
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('Ответ генератора слишком большой.');
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  return text;
}

async function readImageBytes(response: Response, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new Error('Изображение слишком большое.');
  }
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (
    contentType &&
    !contentType.startsWith('image/') &&
    !contentType.startsWith('application/octet-stream')
  ) {
    throw new Error('Генератор вернул не изображение.');
  }
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > maxBytes) throw new Error('Изображение слишком большое.');
    return bytes;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('Изображение слишком большое.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const result = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

async function downloadAsBase64(
  url: string,
  signal: AbortSignal,
  base: string
): Promise<string> {
  if (!isHttpUrl(url) || !isSafeDownloadUrl(url, base)) {
    throw new Error('Генератор вернул недопустимый URL изображения.');
  }
  const parsed = new URL(url);
  const provider = new URL(base);
  if (parsed.origin !== provider.origin) {
    const verdict = await verifyPublicEndpoint(url);
    if (!verdict.ok) throw new Error('Генератор вернул недоступный или приватный URL изображения.');
  }
  const response = await fetch(url, { signal, redirect: 'manual' });
  if (response.status >= 300 && response.status < 400) {
    throw new Error('Генератор вернул редирект на изображение — скачивание не выполнено.');
  }
  if (!response.ok) throw new Error(`Не удалось скачать изображение (HTTP ${response.status}).`);
  const bytes = await readImageBytes(response, MAX_IMAGE_BYTES);
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

/** Проверить endpoint генератора до сетевого запроса. */
async function ensureSafeImageBase(
  provider: ImageProvider,
  base: string
): Promise<Response | null> {
  if (provider === 'local') return null;
  const url = new URL(base);
  if (provider === 'openai' && url.origin === 'https://api.openai.com') return null;
  const host = normalizeHost(url.hostname);
  if (isPrivateNetworkHost(host)) {
    return jsonResponse(
      { error: 'Адрес генератора указывает на приватную сеть или служебный хост.' },
      400
    );
  }
  const verdict = await verifyPublicEndpoint(base);
  if (!verdict.ok) {
    return jsonResponse(
      { error: 'Адрес генератора указывает на приватный или недоступный узел.' },
      400
    );
  }
  return null;
}

export async function handleImages(req: Request): Promise<Response> {
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  let body: ImageRequest;
  try {
    body = (await req.json()) as ImageRequest;
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  const prompt = (body.prompt || '').trim();
  if (!prompt) return jsonResponse({ error: 'Пустой промпт изображения.' }, 400);

  let resolved: { provider: ImageProvider; base: string; model: string };
  try {
    resolved = resolveBase(body);
  } catch (error: unknown) {
    return jsonResponse({ error: error instanceof Error ? error.message : 'Ошибка провайдера.' }, 400);
  }

  const info = imageProviderInfo(resolved.provider);
  const key = (req.headers.get('x-image-key') || '').trim();
  if (info.requiresKey && !key) {
    return jsonResponse(
      { error: `Для провайдера «${info.label}» нужен ключ. Укажите его в настройках изображений.` },
      400
    );
  }
  const unsafe = await ensureSafeImageBase(resolved.provider, resolved.base);
  if (unsafe) return unsafe;

  const negative = (body.negativePrompt || '').trim();
  const composedPrompt = negative ? `${prompt}\nAvoid: ${negative}` : prompt;
  const payload: Record<string, unknown> = {
    model: resolved.model,
    prompt: composedPrompt,
    n: Math.max(1, Math.min(4, Math.round(body.n ?? 1))),
    size: body.size || '1024x1024',
    response_format: 'b64_json',
  };

  let upstream: Response;
  try {
    upstream = await fetch(imageUrl(resolved.base), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(key ? { Authorization: `Bearer ${key}` } : {}),
      },
      body: JSON.stringify(payload),
      signal: timeoutSignal(DEFAULT_TIMEOUT_MS),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return jsonResponse(
      {
        error: `Генератор изображений недоступен: ${message}. Проверьте адрес и что сервер запущен.`,
        code: 'image-provider-unavailable',
      },
      502
    );
  }

  let raw: string;
  try {
    raw = await readTextLimited(upstream, MAX_IMAGE_JSON_BYTES);
  } catch (error: unknown) {
    return jsonResponse(
      { error: error instanceof Error ? error.message : 'Ответ генератора слишком большой.' },
      502
    );
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return jsonResponse({ error: 'Генератор изображений вернул не JSON.' }, 502);
  }
  if (!upstream.ok) {
    const record = data as { error?: { message?: string } | string };
    const message =
      typeof record.error === 'string' ? record.error : record.error?.message;
    return jsonResponse(
      { error: message || `Генератор изображений ответил HTTP ${upstream.status}.` },
      upstream.status
    );
  }

  const first = (data as { data?: Array<{ b64_json?: string; url?: string; revised_prompt?: string }> })
    .data?.[0];
  if (!first) return jsonResponse({ error: 'Генератор изображений вернул пустой ответ.' }, 502);

  let base64 = (first.b64_json || '').trim();
  if (!base64 && first.url) {
    try {
      base64 = await downloadAsBase64(first.url, timeoutSignal(DEFAULT_TIMEOUT_MS), resolved.base);
    } catch (error: unknown) {
      return jsonResponse(
        { error: error instanceof Error ? error.message : 'Не удалось скачать изображение.' },
        502
      );
    }
  }
  if (!base64) return jsonResponse({ error: 'В ответе генератора нет изображения.' }, 502);

  return jsonResponse({
    created: Date.now(),
    data: [{ b64_json: base64, ...(first.revised_prompt ? { revised_prompt: first.revised_prompt } : {}) }],
  });
}

export async function handleImageModels(req: Request): Promise<Response> {
  if (req.method !== 'GET') return jsonResponse({ error: 'Method not allowed' }, 405);
  const url = new URL(req.url);
  const provider = url.searchParams.get('provider');
  const baseParam = (url.searchParams.get('baseUrl') || '').trim();
  const kind: ImageProvider = isProvider(provider) ? provider : 'local';
  const info = imageProviderInfo(kind);
  const base = trimBase(baseParam || info.defaultBaseUrl);
  if (kind === 'local' && !isLoopback(base)) {
    return jsonResponse({ error: 'Локальный провайдер должен указывать на 127.0.0.1.' }, 400);
  }
  if (!base || !isHttpUrl(base)) return jsonResponse({ error: 'Некорректный адрес.' }, 400);
  const key = (req.headers.get('x-image-key') || '').trim();
  if (info.requiresKey && !key) {
    return jsonResponse({ error: `Для «${info.label}» нужен ключ.` }, 400);
  }
  const unsafe = await ensureSafeImageBase(kind, base);
  if (unsafe) return unsafe;
  try {
    const response = await fetch(modelsUrl(base), {
      headers: key ? { Authorization: `Bearer ${key}` } : {},
      signal: timeoutSignal(15_000),
      redirect: 'manual',
    });
    if (response.status >= 300 && response.status < 400) {
      return jsonResponse({ error: 'Генератор ответил редиректом; запрос не выполнен.' }, 502);
    }
    const text = await readTextLimited(response, MAX_MODELS_JSON_BYTES);
    return new Response(text, {
      status: response.status,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  } catch (error: unknown) {
    return jsonResponse(
      { error: error instanceof Error ? error.message : 'Список моделей недоступен.' },
      502
    );
  }
}

export { imageProviderInfo };
