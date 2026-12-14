import { LLMProvider } from '../types/api';
import { asArray, asRecord, asString } from './jsonValue';
import { isProxyAvailable, describeConnectionError } from './llmClient';
import { localModelEndpoints, resolveLocalBase } from './localLlm';

export interface FetchedModel {
  id: string;
  name: string;
  description?: string;
  contextLength?: number;
  tag?: string;
}

function extractErr(errText: string): string {
  try {
    const parsed = asRecord(JSON.parse(errText));
    const error = parsed?.error;
    if (error) {
      const base = typeof error === 'string' ? error : JSON.stringify(error);
      const hint = asString(parsed?.hint);
      return hint && !base.includes(hint) ? `${base} ${hint}` : base;
    }
  } catch {
    /* not JSON */
  }
  return errText.slice(0, 300);
}

/** fetch с человеческим сообщением о сетевом сбое. */
async function safeFetch(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (e) {
    throw new Error(describeConnectionError(e), { cause: e });
  }
}

/**
 * Получает «сырой» ответ от источника моделей.
 * Приоритет — backend-прокси (ключ не покидает наш origin), иначе прямой вызов.
 *
 * Возвращаемый тип — `unknown`: дальше payload разбирают `parse*`-функции, у
 * каждого провайдера своя форма.
 */
async function getRaw(provider: LLMProvider, apiKey: string, customEndpoint?: string): Promise<unknown> {
  if (await isProxyAvailable()) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey?.trim()) headers['x-provider-key'] = apiKey.trim();

    const res = await safeFetch('/api/models', {
      method: 'POST',
      headers,
      body: JSON.stringify({ provider, customEndpoint }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(extractErr(errText));
    }
    return res.json();
  }

  // Прямой вызов (fallback)
  switch (provider) {
    case 'openrouter': {
      const endpoint = customEndpoint || 'https://openrouter.ai/api/v1/models';
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (apiKey?.trim()) headers['Authorization'] = `Bearer ${apiKey.trim()}`;
      const res = await safeFetch(endpoint, { method: 'GET', headers });
      if (!res.ok) throw new Error(`OpenRouter HTTP ${res.status}`);
      return res.json();
    }
    case 'opencodeGo': {
      const endpoint = customEndpoint || 'https://opencode.ai/inference/go/v1/models';
      const res = await safeFetch(endpoint, {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey.trim()}` },
      });
      if (!res.ok) throw new Error(`OpenCode Go HTTP ${res.status}`);
      return res.json();
    }
    case 'gemini': {
      // Ключ заголовком: ссылка с `?key=` светилась бы в истории и логах.
      const endpoint = customEndpoint || 'https://generativelanguage.googleapis.com/v1beta/models';
      const headers: Record<string, string> = apiKey?.trim()
        ? { 'x-goog-api-key': apiKey.trim() }
        : {};
      const res = await safeFetch(endpoint, { method: 'GET', headers });
      if (!res.ok) throw new Error(`Google Gemini HTTP ${res.status}`);
      return res.json();
    }
    case 'openai': {
      const endpoint = customEndpoint || 'https://api.openai.com/v1/models';
      const res = await safeFetch(endpoint, { method: 'GET', headers: { Authorization: `Bearer ${apiKey.trim()}` } });
      if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}`);
      return res.json();
    }
    case 'deepseek': {
      const endpoint = customEndpoint || 'https://api.deepseek.com/models';
      const res = await safeFetch(endpoint, { method: 'GET', headers: { Authorization: `Bearer ${apiKey.trim()}` } });
      if (!res.ok) throw new Error(`DeepSeek HTTP ${res.status}`);
      return res.json();
    }
    case 'anthropic': {
      const endpoint = customEndpoint || 'https://api.anthropic.com/v1/models';
      const res = await safeFetch(endpoint, {
        method: 'GET',
        headers: {
          'x-api-key': apiKey.trim(),
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
      });
      if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}`);
      return res.json();
    }
    default:
      return {};
  }
}

/** Длина контекста из чужого payload'а: только настоящее число. */
function contextLengthOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** Метка создания модели (OpenAI отдаёт `created`) для сортировки «свежее выше». */
function createdOf(value: unknown): number {
  const created = asRecord(value)?.created;
  return typeof created === 'number' && Number.isFinite(created) ? created : 0;
}

export async function fetchProviderModels(
  provider: LLMProvider,
  apiKey: string,
  customEndpoint?: string,
  baseUrl?: string
): Promise<FetchedModel[]> {
  switch (provider) {
    case 'openrouter':
      return await fetchOpenRouterModels(apiKey, customEndpoint);
    case 'gemini':
      return await fetchGeminiModels(apiKey, customEndpoint);
    case 'openai':
      return await fetchOpenAIModels(apiKey, customEndpoint);
    case 'deepseek':
      return await fetchDeepSeekModels(apiKey, customEndpoint);
    case 'opencodeGo':
      return await fetchOpenCodeGoModels(apiKey, customEndpoint);
    case 'anthropic':
      return await fetchAnthropicModels(apiKey, customEndpoint);
    case 'local':
      return await fetchLocalModels(baseUrl);
    default:
      return [];
  }
}

// 1. OpenRouter — весь каталог моделей.
//
// Раньше здесь стоял фильтр «только бесплатные `:free`», и это было единственное
// место, где провайдер отличался от остальных. Ограничение снято целиком: в
// списке все модели, отсортированные по имени (в каталоге их больше сотни, и
// порядок ответа API для человека случайный). `:free`-модели никуда не делись —
// они просто перестали быть фильтром, а «бесплатно» подписывает суффикс `:free`.
async function fetchOpenRouterModels(apiKey?: string, customEndpoint?: string): Promise<FetchedModel[]> {
  const data = await getRaw('openrouter', apiKey || '', customEndpoint);
  const rawList = asRecord(data)?.data;
  if (!Array.isArray(rawList)) {
    throw new Error('Некорректный формат ответа от OpenRouter');
  }

  const models: FetchedModel[] = [];
  for (const model of rawList) {
    const m = asRecord(model);
    if (!m) continue;
    const id = asString(m.id);
    if (!id) continue;
    const description = asString(m.description);
    models.push({
      id,
      name: asString(m.name) || id,
      description: description ? description.slice(0, 160) + '...' : undefined,
      contextLength: contextLengthOf(m.context_length),
    });
  }

  return models.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}

// 2. Google Gemini
async function fetchGeminiModels(apiKey: string, customEndpoint?: string): Promise<FetchedModel[]> {
  if (!apiKey?.trim()) {
    throw new Error('Введите API-ключ Gemini для получения доступных моделей');
  }

  const data = await getRaw('gemini', apiKey, customEndpoint);
  const list = asArray(asRecord(data)?.models);

  const contentModels = list.filter(model => {
    const m = asRecord(model);
    if (!m) return false;
    const name = asString(m.name).toLowerCase();
    const displayName = asString(m.displayName).toLowerCase();
    const desc = asString(m.description).toLowerCase();

    const isGeneration = asArray(m.supportedGenerationMethods).includes('generateContent');

    const isExcluded =
      name.includes('embedding') ||
      name.includes('aqa') ||
      name.includes('bison') ||
      name.includes('2.5') ||
      desc.includes('deprecated') ||
      desc.includes('no longer available') ||
      displayName.includes('deprecated');

    return isGeneration && !isExcluded;
  });

  const parsedModels = contentModels.map(model => {
    const m = asRecord(model) ?? {};
    const rawId = asString(m.name);
    const cleanId = rawId.startsWith('models/') ? rawId.replace('models/', '') : rawId;
    return {
      id: cleanId,
      name: asString(m.displayName) || cleanId,
      description: asString(m.description) || undefined,
      contextLength: contextLengthOf(m.inputTokenLimit),
    };
  });

  if (parsedModels.length === 0) {
    return [
      { id: 'gemini-1.5-flash', name: 'Gemini 1.5 Flash', description: 'Основная высокоскоростная модель Google', tag: 'Популярно' },
      { id: 'gemini-1.5-pro', name: 'Gemini 1.5 Pro', description: 'Флагманская модель с глубоким анализом', tag: 'Флагман' },
      { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash', description: 'Новейшая быстрая модель поколения 2.0', tag: 'Новое' },
      { id: 'gemini-2.0-flash-lite', name: 'Gemini 2.0 Flash Lite', description: 'Экономичная быстрая модель', tag: 'Lite' },
    ];
  }

  return parsedModels;
}

// 3. OpenAI
async function fetchOpenAIModels(apiKey: string, customEndpoint?: string): Promise<FetchedModel[]> {
  if (!apiKey?.trim()) {
    throw new Error('Введите API-ключ OpenAI для получения доступных моделей');
  }

  const data = await getRaw('openai', apiKey, customEndpoint);
  const list = asArray(asRecord(data)?.data);

  const chatModels = list.filter(model => {
    const id = asString(asRecord(model)?.id).toLowerCase();
    const isChat = id.startsWith('gpt-') || id.startsWith('o1') || id.startsWith('o3') || id.startsWith('chatgpt');
    const isExcluded =
      id.includes('realtime') ||
      id.includes('audio') ||
      id.includes('transcribe') ||
      id.includes('embedding') ||
      id.includes('tts') ||
      id.includes('dall-e') ||
      id.includes('moderation');
    return isChat && !isExcluded;
  });

  chatModels.sort((a, b) => createdOf(b) - createdOf(a));

  return chatModels.map(model => {
    const m = asRecord(model) ?? {};
    const id = asString(m.id);
    return {
      id,
      name: id,
      description: `Владелец: ${asString(m.owned_by) || 'OpenAI'}`,
    };
  });
}

// 4. OpenCode Go
async function fetchOpenCodeGoModels(apiKey: string, customEndpoint?: string): Promise<FetchedModel[]> {
  if (!apiKey?.trim()) {
    throw new Error('Введите API-ключ OpenCode Go для получения моделей');
  }
  try {
    const data = await getRaw('opencodeGo', apiKey, customEndpoint);
    const list = asArray(asRecord(data)?.data);
    if (list.length > 0) {
      return list
        .map(model => asRecord(model) ?? {})
        .filter(model => {
          const type = asString(model.type).toLowerCase();
          return !type || type === 'chat';
        })
        .map(model => {
          const id = asString(model.id);
          const name = asString(model.name) || id;
          const description =
            asString(model.description) || `Модель OpenCode Go: ${asString(model.owned_by) || id}`;
          return { id, name, description };
        });
    }
  } catch (error) {
    console.warn('OpenCode Go models endpoint fallback', error);
  }
  return [
    { id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash', description: 'Быстрая модель OpenCode Go' },
    { id: 'kimi-k3', name: 'Kimi K3', description: 'Длинный контекст и проза' },
    { id: 'glm-5.3', name: 'GLM-5.3', description: 'Логика и диалоги' },
  ];
}

// 4b. DeepSeek
async function fetchDeepSeekModels(apiKey: string, customEndpoint?: string): Promise<FetchedModel[]> {
  if (!apiKey?.trim()) {
    throw new Error('Введите API-ключ DeepSeek для получения моделей');
  }

  try {
    const data = await getRaw('deepseek', apiKey, customEndpoint);
    const list = asArray(asRecord(data)?.data);
    if (list.length > 0) {
      return list.map(model => {
        const id = asString(asRecord(model)?.id);
        return {
          id,
          name: id,
          description: id === 'deepseek-reasoner' ? 'Модель глубоких рассуждений R1' : 'Универсальная диалоговая модель V3',
        };
      });
    }
  } catch (e) {
    console.warn('DeepSeek models endpoint fallback', e);
  }

  return [
    {
      id: 'deepseek-chat',
      name: 'DeepSeek V3 (deepseek-chat)',
      description: 'Флагманская модель для прозы, диалогов и структурированных данных',
    },
    {
      id: 'deepseek-reasoner',
      name: 'DeepSeek R1 (deepseek-reasoner)',
      description: 'Продвинутое логическое мышление и анализ драматургии',
    },
  ];
}

// 5. Anthropic
async function fetchAnthropicModels(apiKey: string, customEndpoint?: string): Promise<FetchedModel[]> {
  if (!apiKey?.trim()) {
    throw new Error('Введите API-ключ Anthropic для получения моделей');
  }

  try {
    const data = await getRaw('anthropic', apiKey, customEndpoint);
    const list = asArray(asRecord(data)?.data);
    if (list.length > 0) {
      return list.map(model => {
        const m = asRecord(model) ?? {};
        const id = asString(m.id);
        return {
          id,
          name: asString(m.display_name) || id,
          description: id,
        };
      });
    }
  } catch (e) {
    console.warn('Anthropic models endpoint fallback', e);
  }

  return [
    { id: 'claude-3-7-sonnet-20250219', name: 'Claude 3.7 Sonnet', description: 'Новейшая гибридная модель с адаптивным мышлением и богатым языком', tag: 'New' },
    { id: 'claude-3-5-sonnet-20241022', name: 'Claude 3.5 Sonnet (v2)', description: 'Эталон для литературного повествования и драматургии', tag: 'Популярно' },
    { id: 'claude-3-5-haiku-20241022', name: 'Claude 3.5 Haiku', description: 'Сверхбыстрая и экономичная модель для быстрых черновиков' },
    { id: 'claude-3-opus-20240229', name: 'Claude 3 Opus', description: 'Глубокая проработка персонажей и психологии' },
  ];
}

// 6. Локальный OpenAI-совместимый сервер (Ollama / LM Studio / vLLM).
// Список моделей тянется напрямую из браузера: сервер живёт на машине пользователя,
// поэтому серверный прокси здесь неприменим.
async function fetchLocalModels(baseUrl?: string): Promise<FetchedModel[]> {
  const candidates = localModelEndpoints(resolveLocalBase({ baseUrl }));
  let lastError: unknown = null;

  for (const candidate of candidates) {
    try {
      const res = await safeFetch(candidate.url, { method: 'GET' });
      if (!res.ok) {
        lastError = new Error(`HTTP ${res.status}`);
        continue;
      }
      const data: unknown = await res.json().catch(() => null);
      const models = candidate.kind === 'ollama' ? parseOllamaModels(data) : parseOpenAIModels(data);
      if (models.length > 0) return models;
    } catch (e) {
      lastError = e;
    }
  }

  if (lastError) throw new Error(describeConnectionError(lastError));
  return [];
}

/** OpenAI-форма списка моделей: `{ data: [{ id }] }`. */
function parseOpenAIModels(data: unknown): FetchedModel[] {
  return asArray(asRecord(data)?.data)
    .map(model => asString(asRecord(model)?.id))
    .filter(id => id.length > 0)
    .map(id => ({ id, name: id, tag: 'Локальная' }));
}

/** Ollama-форма списка моделей: `{ models: [{ name | model }] }`. */
function parseOllamaModels(data: unknown): FetchedModel[] {
  return asArray(asRecord(data)?.models)
    .map(model => {
      const m = asRecord(model);
      const name = asString(m?.name);
      return name || asString(m?.model);
    })
    .filter(id => id.length > 0)
    .map(id => ({ id, name: id, tag: 'Локальная' }));
}
