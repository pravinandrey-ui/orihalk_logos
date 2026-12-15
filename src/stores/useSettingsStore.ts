import { create } from 'zustand';
import {
  ApiSettings,
  ImageProvider,
  ImageProviderConfig,
  ImageSettings,
  LLMProvider,
  ProviderConfig,
} from '../types/api';
import type { ChatOpenMode } from '../types/chat';
import type { StageModelRoute } from '../types/pipeline';
import type { ProbeAgentId } from '../types/debugProbe';
import { MODEL_DEBUG_AGENT_IDS, isProbeAgentId } from '../data/modelDebugAgents';
import { readVersioned, remove, setString, writeVersioned } from '../utils/localStore';
import { STORAGE_KEYS } from '../utils/storageKeys';
import {
  normalizeHumanizationLevel,
  type HumanizationLevel,
} from '../utils/humanizationLevel';
import { SETTINGS_SCHEMA_VERSION } from '../utils/storageMigrations';
import { clampChatDockWidth, defaultChatOpenMode, normalizeChatOpenMode } from '../utils/chatOpenMode';
import { DEFAULT_EXTERNAL_PROMPT_TEMPLATE, validateExternalPromptTemplate } from '../utils/externalPrompt';
import { LOCAL_LLM_DEFAULT_BASE } from '../utils/localLlm';
import { asRecord } from '../utils/jsonValue';
import {
  patchStoredProvider,
  pickStoredProvider,
  readKeys,
  type KeysMap,
} from '../utils/settingsNormalize';
import { PROVIDER_ORDER } from '../data/providers';
import { defaultImageSettings } from '../data/imageProviders';
// Резолвер живёт в `utils/tokenSaving` и читает этот же стор. Оттуда берём тип и
// список флагов: один список на стор, UI и тесты. Цикл безопасен — `tokenSaving`
// обращается к стору только внутри функций, а на верхнем уровне объявляет массив.
import { TOKEN_SAVING_FLAGS, type TokenSaving } from '../utils/tokenSaving';

/**
 * Модель OpenRouter по умолчанию.
 *
 * Значение остаётся `:free`-моделью: бесплатные модели у провайдера никуда не
 * делись, они просто перестали быть единственным содержимым каталога. Суффикс
 * `:free` по-прежнему означает «бесплатно» в UI — но денег в отчётах нет:
 * приложение считает только токены.
 */
export const OPENROUTER_DEFAULT_MODEL = 'meta-llama/llama-3.3-70b-instruct:free';

/** Провайдеры в едином порядке (`data/providers`) — один список на всё приложение. */
const PROVIDERS: LLMProvider[] = PROVIDER_ORDER;

/**
 * Режим подключения (историческое поле хранилища).
 *
 * Провайдеры вызываются только напрямую из браузера (`utils/llmClient`), поэтому
 * значение не влияет на транспорт и читается лишь для совместимости бэкапов:
 *  - auto — прежний «прокси → браузер», сейчас совпадает с `browser`;
 *  - proxy — прежний «только /api/llm» (серверный прокси снят с вызова модели);
 *  - browser — прямой вызов из браузера (единственный фактический путь).
 */
type ConnectionMode = 'auto' | 'proxy' | 'browser';

function normalizeConnectionMode(value: unknown): ConnectionMode {
  return value === 'proxy' || value === 'browser' ? value : 'auto';
}

/**
 * Канал обращения по умолчанию: с ним стартуют новые этапы, мастер книги,
 * адаптация промптов и служебные агенты. Уже настроенные этапы книг не
 * перезаписываются — их режим правится в пайплайне.
 */
export type DefaultStageChannel = 'api' | 'external';

/**
 * Дефолт — внешний чат: приложение умеет работать без ключа API, поэтому «молча
 * в API» быть не должно. Тот же смысл у `DEFAULT_STAGE_MODE` после нормализации.
 */
export const DEFAULT_STAGE_CHANNEL: DefaultStageChannel = 'external';

function normalizeDefaultStageChannel(value: unknown): DefaultStageChannel {
  return value === 'api' ? 'api' : DEFAULT_STAGE_CHANNEL;
}

/**
 * Режим отладки моделей: главный тумблер и чек-лист агентов.
 *
 * Выключенный режим — не «не работает»: значение читает только
 * `isModelDebugOn`, поэтому снятый тумблер возвращает обычную запись в книгу без
 * перезапуска и без потери очереди (пробы — сессия, не книга).
 */
interface ModelDebugSettings {
  enabled: boolean;
  agents: ProbeAgentId[];
}

const DEFAULT_MODEL_DEBUG: ModelDebugSettings = { enabled: false, agents: [] };

/**
 * Терпимое чтение режима отладки: `enabled` строго boolean, неизвестные id
 * отбрасываются. Битое сохранение не должно включать отладку само по себе.
 */
function normalizeModelDebug(value: unknown): ModelDebugSettings {
  if (!value || typeof value !== 'object') return { ...DEFAULT_MODEL_DEBUG };
  const raw = value as Record<string, unknown>;
  const agents = Array.isArray(raw.agents)
    ? Array.from(new Set(raw.agents.filter(isProbeAgentId)))
    : [];
  return { enabled: raw.enabled === true, agents };
}

/**
 * Запомненные модели агентов: `agentModels[agentId]` сильнее глобальных настроек,
 * но слабее маршрута этапа (этап передаёт его явно).
 *
 * Пишут только ручные вызовы; для этапных агентов модель живёт в пайплайне, и
 * второго места правды здесь нет.
 */
function normalizeAgentModels(value: unknown): Partial<Record<string, StageModelRoute>> {
  if (!value || typeof value !== 'object') return {};
  const result: Partial<Record<string, StageModelRoute>> = {};
  for (const [agentId, route] of Object.entries(value as Record<string, unknown>)) {
    if (!MODEL_DEBUG_AGENT_IDS.includes(agentId as ProbeAgentId)) continue;
    if (!route || typeof route !== 'object') continue;
    const source = route as Record<string, unknown>;
    if (!PROVIDERS.includes(source.provider as LLMProvider)) continue;
    const model = typeof source.model === 'string' && source.model.trim() ? source.model : undefined;
    result[agentId] = { provider: source.provider as LLMProvider, ...(model ? { model } : {}) };
  }
  return result;
}

/** Глубина контекста: сколько предыдущих глав включать в промпт агентам. */
const CONTEXT_DEPTH_MIN = 0;
const CONTEXT_DEPTH_MAX = 10;
export const DEFAULT_CONTEXT_DEPTH = 3;

/** Нормализация глубины контекста: целое в допустимом диапазоне, иначе дефолт. */
function normalizeContextDepth(value: unknown): number {
  const n =
    typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : DEFAULT_CONTEXT_DEPTH;
  return Math.min(CONTEXT_DEPTH_MAX, Math.max(CONTEXT_DEPTH_MIN, n));
}

/** Интервал авто-сжатия Библии: целое ≥ 0 (0 — только вручную). */
const BIBLE_COMPACTION_INTERVAL_MAX = 50;
const DEFAULT_BIBLE_COMPACTION_INTERVAL = 0;

function normalizeBibleCompactionInterval(value: unknown): number {
  const n =
    typeof value === 'number' && Number.isFinite(value)
      ? Math.round(value)
      : DEFAULT_BIBLE_COMPACTION_INTERVAL;
  return Math.min(BIBLE_COMPACTION_INTERVAL_MAX, Math.max(0, n));
}

/**
 * Шаблоны обёртки внешнего промпта: один глобальный, опциональные per-chat и
 * per-agent. Плейсхолдеры: `{{system}}`, `{{user}}`, `{{agentName}}`, `{{chatName}}`.
 * Разрешение (`getExternalPromptTemplate`) идёт по приоритету
 * **per-agent → per-chat → global → default**.
 */
interface ExternalPromptTemplates {
  global: string;
  perChat: Record<string, string>;
  perAgent: Record<string, string>;
}

/** Терпимое чтение шаблонов: невалидные значения откатываются к дефолту. */
export function normalizeExternalPromptTemplates(value: unknown): ExternalPromptTemplates {
  const result: ExternalPromptTemplates = {
    global: DEFAULT_EXTERNAL_PROMPT_TEMPLATE,
    perChat: {},
    perAgent: {},
  };
  if (!value || typeof value !== 'object') return result;
  const raw = value as Partial<ExternalPromptTemplates>;
  if (typeof raw.global === 'string' && validateExternalPromptTemplate(raw.global).ok) {
    result.global = raw.global;
  }
  for (const [mapKey, target] of [
    ['perChat', result.perChat],
    ['perAgent', result.perAgent],
  ] as const) {
    const source = raw[mapKey];
    if (!source || typeof source !== 'object') continue;
    for (const [id, template] of Object.entries(source)) {
      if (typeof template === 'string' && validateExternalPromptTemplate(template).ok) {
        target[id] = template;
      }
    }
  }
  return result;
}

/**
 * Полезная нагрузка импорта шаблонов мастерской (из бэкапа агентов или полного
 * бэкапа рабочего пространства). Все поля аддитивны и опциональны: старые
 * бэкапы без них импортируются как раньше.
 */
interface ExternalPromptTemplatePayload {
  externalPromptTemplate?: unknown;
  briefPromptTemplate?: unknown;
  stylePromptTemplate?: unknown;
  genrePromptTemplate?: unknown;
}

/** Терпимое чтение текстового шаблона из бэкапа: пусто → `null` (дефолт). */
function normalizeOptionalTemplate(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * Не-секретный снимок настроек для бэкапа: всё, кроме ключей API. Ключи сюда
 * не проецируются принципиально — импорт их тоже не трогает.
 */
export interface NonSecretSettings {
  connectionMode: ConnectionMode;
  contextReuse: boolean;
  promptCaching: boolean;
  qualityGate: boolean;
  contextDepth: number;
  continuityStructural: boolean;
  continuityLlm: boolean;
  finaleLlm: boolean;
  summaryLlm: boolean;
  bibleAutoCompaction: boolean;
  bibleCompactionInterval: number;
  defaultStageChannel: DefaultStageChannel;
  pauseBeforeRevision: boolean;
  defaultProvider: LLMProvider;
  fallbackProvider: LLMProvider | 'none';
  /** Как открывать внешние чаты на этом устройстве. */
  chatOpenMode: ChatOpenMode;
  /** Ширина встроенной панели чата, px. */
  chatDockWidth: number;
  /**
   * Провайдеры: переносится только `model`. `baseUrl`/`customEndpoint` из файла
   * **не принимаются и не выгружаются** — это свойство устройства (как
   * `mirrorFolderPath`): адрес решает, куда уйдёт ключ и текст главы, а бэкап
   * приходит от другого человека. Поля остались в типе ради старых файлов.
   */
  providers: Partial<
    Record<LLMProvider, { model?: string; baseUrl?: string; customEndpoint?: string }>
  >;
}

/** Терпимое чтение настроек изображений: неизвестный провайдер — локальный. */
function normalizeImageProviderConfig(
  value: unknown,
  fallback: ImageProviderConfig
): ImageProviderConfig {
  const record = asRecord(value) ?? {};
  const model = typeof record.model === 'string' && record.model.trim() ? record.model : fallback.model;
  const baseUrl =
    typeof record.baseUrl === 'string' && record.baseUrl.trim() ? record.baseUrl : fallback.baseUrl;
  const timeoutMs =
    typeof record.timeoutMs === 'number' && Number.isFinite(record.timeoutMs) && record.timeoutMs > 0
      ? record.timeoutMs
      : fallback.timeoutMs;
  return { ...fallback, apiKey: '', model, ...(baseUrl ? { baseUrl } : {}), ...(timeoutMs ? { timeoutMs } : {}) };
}

function normalizeImageSettings(value: unknown): ImageSettings {
  const fallback = defaultImageSettings();
  const record = asRecord(value) ?? {};
  const provider =
    record.provider === 'openai' || record.provider === 'custom' || record.provider === 'local'
      ? (record.provider as ImageProvider)
      : fallback.provider;
  return {
    provider,
    local: normalizeImageProviderConfig(record.local, fallback.local),
    openai: normalizeImageProviderConfig(record.openai, fallback.openai),
    custom: normalizeImageProviderConfig(record.custom, fallback.custom),
  };
}

const DEFAULT_SETTINGS: ApiSettings = {
  openai: {
    apiKey: '',
    model: 'gpt-4o-mini',
  },
  anthropic: {
    apiKey: '',
    model: 'claude-3-5-sonnet-20241022',
  },
  gemini: {
    apiKey: '',
    model: 'gemini-1.5-flash',
  },
  deepseek: {
    apiKey: '',
    model: 'deepseek-chat',
  },
  openrouter: {
    apiKey: '',
    model: OPENROUTER_DEFAULT_MODEL,
  },
  opencodeGo: {
    apiKey: '',
    model: 'deepseek-v4.1-flash',
  },
  // Локальный OpenAI-совместимый сервер (Ollama / LM Studio / vLLM): ключ не
  // нужен, модель выбирается из списка сервера, адрес — с фолбэком на Ollama.
  local: {
    apiKey: '',
    model: '',
    baseUrl: LOCAL_LLM_DEFAULT_BASE,
  },
  images: defaultImageSettings(),
  // После миграции Gemini -> DeepSeek: основная модель DeepSeek,
  // резерв — бесплатные модели OpenRouter.
  defaultProvider: 'deepseek',
  fallbackProvider: 'openrouter',
};

interface SettingsState {
  settings: ApiSettings;
  /** Хранить ли ключи на устройстве между перезапусками (localStorage). По умолчанию false. */
  rememberKeys: boolean;
  /** Управляемый транспорт запросов к провайдерам. */
  connectionMode: ConnectionMode;
  /** Переиспользовать историю диалога между вызовами (экономия токенов). */
  contextReuse: boolean;
  /** Кэшировать стабильный префикс (Библия + синопсис) у провайдера. */
  promptCaching: boolean;
  /**
   * Гейт качества ревизии: сравнивать оценки критика «до/после» правки.
   * Отключение экономит 1–2 вызова критика на главу.
   */
  qualityGate: boolean;
  /**
   * Сколько предыдущих глав включать во входящий контекст агентов (0–10).
   * 0 — только концепция книги и Библия мира (минимум входящих токенов).
   */
  contextDepth: number;
  /**
   * Локальная (детерминированная) проверка непрерывности: инварианты Библии и
   * упоминания «мёртвых» сущностей в тексте. Не использует LLM. По умолчанию вкл.
   */
  continuityStructural: boolean;
  /**
   * ИИ-проверка непрерывности. Выключение экономит 1 вызов на главу — остаётся
   * только локальная проверка. По умолчанию вкл.
   */
  continuityLlm: boolean;
  /**
   * ИИ-часть финализации (финализатор и аудитор финала). Выключение оставляет
   * только детерминированную оценку линий. По умолчанию вкл.
   */
  finaleLlm: boolean;
  /**
   * ИИ-полировка саммари произведения («Улучшить ИИ»). Выключение оставляет
   * только детерминированную сборку сводки. По умолчанию вкл.
   */
  summaryLlm: boolean;
  /** Авто-сжатие Библии после N глав (по умолчанию выкл). */
  bibleAutoCompaction: boolean;
  /** Через сколько глав актуализации запускать авто-сжатие (0 — только вручную). */
  bibleCompactionInterval: number;
  /**
   * Канал обращения по умолчанию (`api` | `external`). Отсюда стартуют новые
   * этапы, мастер книги и служебные агенты — «молча в API» не ходит никто.
   */
  defaultStageChannel: DefaultStageChannel;
  /** Как открывать внешние чаты: внутри панели или в системном браузере. */
  chatOpenMode: ChatOpenMode;
  /** Ширина встроенной панели чата, px. */
  chatDockWidth: number;
  /**
   * Спрашивать ли замечания Критика перед ревизией в непрерывном прогоне.
   * Значение — дефолт диалога генерации, в книгу не пишется.
   */
  pauseBeforeRevision: boolean;
  /**
   * Параллелить аналитические этапы («Непрерывность», «Бета-отзыв», «Критика»).
   * По умолчанию выключено: параллельный режим идёт без живого стрима, и это
   * должно быть решением автора, а не тихим ускорением.
   *
   * Это **значение по умолчанию**: провайдер без своей карты экономии читает его
   * через `resolveTokenSaving`.
   */
  parallelAnalysis: boolean;
  /**
   * Интенсивность гуманизации по умолчанию (`utils/humanizationLevel.ts`).
   * Книга может переопределить значение; «сбалансированно» — встроенный дефолт.
   */
  humanizationLevel: HumanizationLevel;
  /**
   * Своя экономия токенов у конкретного провайдера. Ключа нет — работают
   * глобальные значения выше; ключ есть — его флаги заменяют глобальные целиком.
   *
   * Аддитивное поле: старые сохранения читаются как «дефолты», отдельная
   * миграция схемы не нужна.
   */
  tokenSavingByProvider: Partial<Record<LLMProvider, TokenSaving>>;
  /** Шаблоны обёртки внешнего промпта (глобальный + per-chat + per-agent). */
  externalPromptTemplate: ExternalPromptTemplates;
  /** Шаблон промпта проработки идеи. `null` — встроенный дефолт. */
  briefPromptTemplate: string | null;
  /** Шаблон промпта структурного профиля стиля. `null` — встроенный дефолт. */
  stylePromptTemplate: string | null;
  /** Шаблон промпта импорта/обогащения жанров. `null` — встроенный дефолт. */
  genrePromptTemplate: string | null;
  /** Режим отладки моделей: результат агентов ждёт решения в пробах. */
  modelDebug: ModelDebugSettings;
  /** Запомненные модели агентов (ручные вызовы): `agentId → маршрут`. */
  agentModels: Partial<Record<string, StageModelRoute>>;
  /** Включить/выключить режим и чек-лист агентов (частичное обновление). */
  setModelDebug: (patch: Partial<ModelDebugSettings>) => void;
  /** Тумблер одного агента в чек-листе. */
  toggleModelDebugAgent: (agentId: ProbeAgentId) => void;
  /** Запомнить модель за агентом — следующий его вызов пойдёт этой моделью. */
  rememberAgentModel: (agentId: string, route: StageModelRoute) => void;
  /** Забыть запомненную модель: агент снова работает по настройкам/этапу. */
  forgetAgentModel: (agentId: string) => void;
  /** Удалить сохранённые на устройстве ключи и очистить их из памяти. */
  forgetKeys: () => void;
  /**
   * Сброс настроек приложения к чисто установке, включая забытые ключи.
   *
   * Граница ответственности принципиальна: метод трогает только ключи
   * настроек. Книги, главы, Библия и история версий живут в других ключах
   * хранилища и здесь даже не перечисляются — удаление проектов остаётся
   * отдельным явным действием.
   */
  resetSettings: () => void;
  updateProviderConfig: (provider: LLMProvider, config: Partial<ProviderConfig>) => void;
  updateImageSettings: (config: Partial<ImageSettings>) => void;
  setDefaultProvider: (provider: LLMProvider) => void;
  setFallbackProvider: (provider: LLMProvider | 'none') => void;
  setRememberKeys: (remember: boolean) => void;
  setConnectionMode: (mode: ConnectionMode) => void;
  setContextReuse: (value: boolean) => void;
  setPromptCaching: (value: boolean) => void;
  setQualityGate: (value: boolean) => void;
  setContextDepth: (value: number) => void;
  setContinuityStructural: (value: boolean) => void;
  setContinuityLlm: (value: boolean) => void;
  setFinaleLlm: (value: boolean) => void;
  setSummaryLlm: (value: boolean) => void;
  setBibleAutoCompaction: (value: boolean) => void;
  setBibleCompactionInterval: (value: number) => void;
  setDefaultStageChannel: (value: DefaultStageChannel) => void;
  setChatOpenMode: (value: ChatOpenMode) => void;
  setChatDockWidth: (value: number) => void;
  setPauseBeforeRevision: (value: boolean) => void;
  setParallelAnalysis: (value: boolean) => void;
  setHumanizationLevel: (value: HumanizationLevel) => void;
  /**
   * Свои значения экономии у провайдера. `null` — вернуть провайдера к общим
   * дефолтам (ключ карты удаляется, а не хранит копию дефолтов).
   */
  setProviderTokenSaving: (provider: LLMProvider, value: TokenSaving | null) => void;
  /** Глобальный шаблон обёртки внешнего промпта. */
  setExternalPromptGlobal: (template: string) => void;
  /** Per-chat переопределение шаблона. */
  setExternalPromptForChat: (chatId: string, template: string) => void;
  /** Удаляет per-chat шаблон — чат снова использует глобальный. */
  resetExternalPromptForChat: (chatId: string) => void;
  /** Per-agent переопределение шаблона (строгая рамка для JSON-агентов и пр.). */
  setExternalPromptForAgent: (agentId: string, template: string) => void;
  /** Удаляет per-agent шаблон — агент снова использует per-chat/глобальный. */
  resetExternalPromptForAgent: (agentId: string) => void;
  /** Разрешение шаблона: per-agent → per-chat → глобальный → default. */
  getExternalPromptTemplate: (chatId?: string, agentId?: string) => string;
  /** Шаблон промпта проработки идеи (`null` — сброс к встроенному дефолту). */
  setBriefPromptTemplate: (template: string | null) => void;
  /** Шаблон промпта структурного профиля стиля (`null` — дефолт). */
  setStylePromptTemplate: (template: string | null) => void;
  /** Шаблон промпта импорта авторов (`null` — дефолт). */
  /** Шаблон промпта импорта/обогащения жанров (`null` — дефолт). */
  setGenrePromptTemplate: (template: string | null) => void;
  resetBriefPromptTemplate: () => void;
  resetStylePromptTemplate: () => void;
  resetGenrePromptTemplate: () => void;
  /**
   * Применяет шаблоны мастерской из бэкапа. Толерантно: отсутствующие/битые поля
   * игнорируются, старые бэкапы импортируются как раньше.
   */
  importExternalPromptTemplates: (payload: ExternalPromptTemplatePayload) => void;
  /** Снимок не-секретных настроек для бэкапа (ключи API исключены). */
  exportNonSecretSettings: () => NonSecretSettings;
  /**
   * Терпимо применяет не-секретные настройки из бэкапа: неизвестные/битые поля
   * игнорируются, ключи API не читаются и не пишутся.
   */
  importNonSecretSettings: (payload: unknown) => void;
  hasKeyForProvider: (provider: LLMProvider) => boolean;
  getActiveConfig: () => { provider: LLMProvider; config: ProviderConfig };
  getFallbackConfig: () => { provider: LLMProvider; config: ProviderConfig } | null;
}

/**
 * Нормализация модели: убираем префикс `models/` у Gemini и подставляем модель
 * по умолчанию, если модель не задана.
 *
 * Дописывания `:free` у OpenRouter здесь больше нет: провайдер обычный, и любая
 * выбранная модель (в том числе платная) сохраняется как есть. Старые сохранения
 * с `:free` читаются без изменений.
 */
function normalizeProvider(provider: LLMProvider, config: ProviderConfig): ProviderConfig {
  const normalized: ProviderConfig = { ...config };

  if (provider === 'openrouter' && !normalized.model) {
    normalized.model = OPENROUTER_DEFAULT_MODEL;
  }

  if (provider === 'gemini' && normalized.model) {
    if (normalized.model.startsWith('models/')) {
      normalized.model = normalized.model.replace(/^models\//, '');
    }
  }

  return normalized;
}

/**
 * Карта «своя экономия токенов у провайдера». Читается терпимо: неизвестные
 * провайдеры и небулевы флаги отбрасываются, поэтому битое сохранение не ломает
 * настройки. Карта без единого поля не сохраняется — иначе провайдер выглядел бы
 * как «со своими значениями», повторяющими дефолты.
 */
function normalizeTokenSavingByProvider(
  raw: unknown
): Partial<Record<LLMProvider, TokenSaving>> {
  const source = asRecord(raw);
  if (!source) return {};

  const result: Partial<Record<LLMProvider, TokenSaving>> = {};
  for (const provider of PROVIDERS) {
    const entry = asRecord(source[provider]);
    if (!entry) continue;
    // Частичная карта не принимается: смесь «два флага от провайдера, два от
    // дефолта» невозможно объяснить в интерфейсе.
    if (!TOKEN_SAVING_FLAGS.every(flag => typeof entry[flag] === 'boolean')) continue;
    result[provider] = {
      contextReuse: entry.contextReuse === true,
      promptCaching: entry.promptCaching === true,
      qualityGate: entry.qualityGate === true,
      parallelAnalysis: entry.parallelAnalysis === true,
    };
  }
  return result;
}

/**
 * `source` — явно пустые данные для дефолтов. Обычный старт читает хранилище;
 * сброс настроек вызывает ту же нормализацию с пустыми картами и потому не
 * держит вторую копию дефолтов, которая неизбежно разошлась бы.
 */
function loadInitialSettings(source?: {
  base?: unknown;
  keys?: KeysMap;
  imageKeys?: Record<string, string>;
}): {
  settings: ApiSettings;
  rememberKeys: boolean;
  connectionMode: ConnectionMode;
  contextReuse: boolean;
  promptCaching: boolean;
  qualityGate: boolean;
  contextDepth: number;
  continuityStructural: boolean;
  continuityLlm: boolean;
  finaleLlm: boolean;
  summaryLlm: boolean;
  bibleAutoCompaction: boolean;
  bibleCompactionInterval: number;
  defaultStageChannel: DefaultStageChannel;
  chatOpenMode: ChatOpenMode;
  chatDockWidth: number;
  pauseBeforeRevision: boolean;
  parallelAnalysis: boolean;
  humanizationLevel: HumanizationLevel;
  tokenSavingByProvider: Partial<Record<LLMProvider, TokenSaving>>;
  externalPromptTemplate: ExternalPromptTemplates;
  briefPromptTemplate: string | null;
  stylePromptTemplate: string | null;
  genrePromptTemplate: string | null;
  modelDebug: ModelDebugSettings;
  agentModels: Partial<Record<string, StageModelRoute>>;
} {
  // Единственный источник истины — ключ настроек v2: секреты живут отдельно
  // (`apiKeys`), архивный формат v1 больше не читается.
  const versioned = source
    ? { data: source.base }
    : readVersioned<unknown>({
        key: STORAGE_KEYS.settings,
        currentVersion: SETTINGS_SCHEMA_VERSION,
      });
  const base = asRecord(versioned.data) ?? {};

  const settings: ApiSettings = { ...DEFAULT_SETTINGS };
  for (const p of PROVIDERS) {
    settings[p] = normalizeProvider(p, {
      ...DEFAULT_SETTINGS[p],
      ...patchStoredProvider(base[p]),
      apiKey: '',
    });
  }

  settings.images = normalizeImageSettings(base.images);

  settings.defaultProvider = pickStoredProvider(base.defaultProvider, DEFAULT_SETTINGS.defaultProvider);
  settings.fallbackProvider =
    base.fallbackProvider === 'none' || PROVIDERS.includes(base.fallbackProvider as LLMProvider)
      ? (base.fallbackProvider as LLMProvider | 'none')
      : DEFAULT_SETTINGS.fallbackProvider;

  // Ключи: только ключ `apiKeys` на устройстве — при «Запомнить ключ».
  const storedKeys: KeysMap = source ? (source.keys ?? {}) : readKeys(STORAGE_KEYS.apiKeys);
  for (const p of PROVIDERS) {
    const key = storedKeys[p];
    if (key) settings[p].apiKey = key;
  }
  const storedImageKeys: Record<string, string> = source
    ? (source.imageKeys ?? {})
    : ((readKeys(STORAGE_KEYS.imageApiKeys) as Record<string, string>) ?? {});
  for (const p of ['local', 'openai', 'custom'] as const) {
    const key = storedImageKeys[p];
    if (key) settings.images[p].apiKey = key;
  }

  const rememberKeys = base.rememberKeys === true;

  const connectionMode = normalizeConnectionMode(base.connectionMode);

  // Флаги экономии токенов: по умолчанию выключены, чтобы не менять поведение.
  const contextReuse = base.contextReuse === true;
  const promptCaching = base.promptCaching === true;
  // Гейт качества ревизии включён по умолчанию; выключается только явно (false).
  const qualityGate = base.qualityGate !== false;
  // Глубина контекста: 3 предыдущие главы по умолчанию.
  const contextDepth = normalizeContextDepth(base.contextDepth);

  // Библия и непрерывность: локальная и ИИ-проверки включены по умолчанию
  // (поведение как раньше), авто-сжатие — выключено.
  const continuityStructural = base.continuityStructural !== false;
  const continuityLlm = base.continuityLlm !== false;
  // Финализация («финализатор» + «аудитор финала») — по умолчанию вкл.
  const finaleLlm = base.finaleLlm !== false;
  // ИИ-полировка саммари произведения — по умолчанию вкл.
  const summaryLlm = base.summaryLlm !== false;
  const bibleAutoCompaction = base.bibleAutoCompaction === true;
  const bibleCompactionInterval = normalizeBibleCompactionInterval(base.bibleCompactionInterval);
  // Канал обращения по умолчанию и пауза «замечания → ревизия»: аддитивные
  // поля, схему настроек не поднимаем — старые сохранения читаются как раньше.
  const defaultStageChannel = normalizeDefaultStageChannel(base.defaultStageChannel);
  const chatOpenMode =
    base.chatOpenMode === undefined ? defaultChatOpenMode() : normalizeChatOpenMode(base.chatOpenMode);
  const chatDockWidth = clampChatDockWidth(base.chatDockWidth);
  const pauseBeforeRevision = base.pauseBeforeRevision !== false;
  // Параллельный анализ — аддитивное поле: старые сохранения читаются как «выкл.».
  const parallelAnalysis = base.parallelAnalysis === true;
  // Интенсивность гуманизации — аддитивное поле: старые настройки читаются как
  // «сбалансированно».
  const humanizationLevel = normalizeHumanizationLevel(base.humanizationLevel);
  // Свои значения экономии по провайдеру — тоже аддитивное поле.
  const tokenSavingByProvider = normalizeTokenSavingByProvider(base.tokenSavingByProvider);

  // Шаблоны внешнего промпта: аддитивное поле, схему настроек не поднимаем.
  const externalPromptTemplate = normalizeExternalPromptTemplates(base.externalPromptTemplate);
  const briefPromptTemplate = normalizeOptionalTemplate(base.briefPromptTemplate);
  const stylePromptTemplate = normalizeOptionalTemplate(base.stylePromptTemplate);
  const genrePromptTemplate = normalizeOptionalTemplate(base.genrePromptTemplate);
  // Режим отладки и запомненные модели агентов — аддитивные поля: ключей
  // хранения не появляется, старые сохранения читаются как «выключено».
  const modelDebug = normalizeModelDebug(base.modelDebug);
  const agentModels = normalizeAgentModels(base.agentModels);

  return {
    settings,
    rememberKeys,
    connectionMode,
    contextReuse,
    promptCaching,
    qualityGate,
    contextDepth,
    continuityStructural,
    continuityLlm,
    finaleLlm,
    summaryLlm,
    bibleAutoCompaction,
    bibleCompactionInterval,
    defaultStageChannel,
    chatOpenMode,
    chatDockWidth,
    pauseBeforeRevision,
    parallelAnalysis,
    humanizationLevel,
    tokenSavingByProvider,
    externalPromptTemplate,
    briefPromptTemplate,
    stylePromptTemplate,
    genrePromptTemplate,
    modelDebug,
    agentModels,
  };
}

function persist(
  state: Pick<
    SettingsState,
    | 'settings'
    | 'rememberKeys'
    | 'connectionMode'
    | 'contextReuse'
    | 'promptCaching'
    | 'qualityGate'
    | 'contextDepth'
    | 'continuityStructural'
    | 'continuityLlm'
    | 'finaleLlm'
    | 'summaryLlm'
    | 'bibleAutoCompaction'
    | 'bibleCompactionInterval'
    | 'defaultStageChannel'
    | 'chatOpenMode'
    | 'chatDockWidth'
    | 'pauseBeforeRevision'
    | 'parallelAnalysis'
    | 'humanizationLevel'
    | 'tokenSavingByProvider'
    | 'externalPromptTemplate'
    | 'briefPromptTemplate'
    | 'stylePromptTemplate'
    | 'genrePromptTemplate'
    | 'modelDebug'
    | 'agentModels'
  >
): void {
  const {
    settings,
    rememberKeys,
    connectionMode,
    contextReuse,
    promptCaching,
    qualityGate,
    contextDepth,
    continuityStructural,
    continuityLlm,
    finaleLlm,
    summaryLlm,
    bibleAutoCompaction,
    bibleCompactionInterval,
    defaultStageChannel,
    chatOpenMode,
    chatDockWidth,
    pauseBeforeRevision,
    parallelAnalysis,
    tokenSavingByProvider,
    externalPromptTemplate,
    briefPromptTemplate,
    stylePromptTemplate,
    genrePromptTemplate,
    modelDebug,
    agentModels,
  } = state;

  const stripped: Record<string, unknown> = {
    defaultProvider: settings.defaultProvider,
    fallbackProvider: settings.fallbackProvider,
    rememberKeys,
    connectionMode,
    contextReuse,
    promptCaching,
    qualityGate,
    contextDepth,
    continuityStructural,
    continuityLlm,
    finaleLlm,
    summaryLlm,
    bibleAutoCompaction,
    bibleCompactionInterval,
    defaultStageChannel,
    chatOpenMode,
    chatDockWidth,
    pauseBeforeRevision,
    parallelAnalysis,
    tokenSavingByProvider,
    externalPromptTemplate,
    briefPromptTemplate,
    stylePromptTemplate,
    genrePromptTemplate,
    modelDebug,
    agentModels,
  };
  for (const p of PROVIDERS) {
    stripped[p] = {
      model: settings[p].model,
      customEndpoint: settings[p].customEndpoint,
      baseUrl: settings[p].baseUrl,
    };
  }
  stripped.images = {
    provider: settings.images.provider,
    local: {
      model: settings.images.local.model,
      baseUrl: settings.images.local.baseUrl,
      timeoutMs: settings.images.local.timeoutMs,
    },
    openai: {
      model: settings.images.openai.model,
      baseUrl: settings.images.openai.baseUrl,
      timeoutMs: settings.images.openai.timeoutMs,
    },
    custom: {
      model: settings.images.custom.model,
      baseUrl: settings.images.custom.baseUrl,
      timeoutMs: settings.images.custom.timeoutMs,
    },
  };
  writeVersioned(STORAGE_KEYS.settings, SETTINGS_SCHEMA_VERSION, stripped);

  if (rememberKeys) {
    const keys: KeysMap = {};
    for (const p of PROVIDERS) {
      if (settings[p].apiKey) keys[p] = settings[p].apiKey;
    }
    // Сохраняем на устройстве (localStorage) — ключи переживают перезапуск приложения.
    setString(STORAGE_KEYS.apiKeys, JSON.stringify(keys));
    const imageKeys: Record<string, string> = {};
    for (const p of ['local', 'openai', 'custom'] as const) {
      if (settings.images[p].apiKey) imageKeys[p] = settings.images[p].apiKey;
    }
    setString(STORAGE_KEYS.imageApiKeys, JSON.stringify(imageKeys));
  } else {
    remove(STORAGE_KEYS.apiKeys);
    remove(STORAGE_KEYS.imageApiKeys);
  }
}

const initial = loadInitialSettings();
// Первичная запись: фиксируем схему v2 и снимаем ключи, если их не просили хранить.
persist(initial);

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: initial.settings,
  rememberKeys: initial.rememberKeys,
  connectionMode: initial.connectionMode,
  contextReuse: initial.contextReuse,
  promptCaching: initial.promptCaching,
  qualityGate: initial.qualityGate,
  contextDepth: initial.contextDepth,
  continuityStructural: initial.continuityStructural,
  continuityLlm: initial.continuityLlm,
  finaleLlm: initial.finaleLlm,
  summaryLlm: initial.summaryLlm,
  bibleAutoCompaction: initial.bibleAutoCompaction,
  bibleCompactionInterval: initial.bibleCompactionInterval,
  defaultStageChannel: initial.defaultStageChannel,
  chatOpenMode: initial.chatOpenMode,
  chatDockWidth: initial.chatDockWidth,
  pauseBeforeRevision: initial.pauseBeforeRevision,
  parallelAnalysis: initial.parallelAnalysis,
  humanizationLevel: initial.humanizationLevel,
  tokenSavingByProvider: initial.tokenSavingByProvider,
  externalPromptTemplate: initial.externalPromptTemplate,
  briefPromptTemplate: initial.briefPromptTemplate,
  stylePromptTemplate: initial.stylePromptTemplate,
  genrePromptTemplate: initial.genrePromptTemplate,
  modelDebug: initial.modelDebug,
  agentModels: initial.agentModels,

  forgetKeys: () => {
    set(state => {
      const cleared: ApiSettings = { ...state.settings };
      for (const p of PROVIDERS) {
        cleared[p] = { ...cleared[p], apiKey: '' };
      }
      const clearedImages: ImageSettings = { ...cleared.images };
      for (const p of ['local', 'openai', 'custom'] as const) {
        clearedImages[p] = { ...clearedImages[p], apiKey: '' };
      }
      cleared.images = clearedImages;
      const next = { ...state, settings: cleared, rememberKeys: false };
      persist(next);
      remove(STORAGE_KEYS.apiKeys);
      remove(STORAGE_KEYS.imageApiKeys);
      return { settings: cleared, rememberKeys: false };
    });
  },

  resetSettings: () => {
    // Та же нормализация, что и при первом запуске, но с пустыми данными:
    // дефолты не дублируются и сброс не читает пользовательские настройки.
    const defaults = loadInitialSettings({ base: {}, keys: {}, imageKeys: {} });
    const next: SettingsState = { ...get(), ...defaults };
    // `persist` с `rememberKeys: false` снимает оба ключа с ключами API.
    persist(next);
    set(defaults);
  },

  updateProviderConfig: (provider, config) => {
    set(state => {
      const updatedConfig = { ...config };

      // `:free` больше не дописывается: OpenRouter — обычный провайдер, модель
      // сохраняется ровно такой, какую выбрал автор.

      if (provider === 'gemini' && updatedConfig.model) {
        if (updatedConfig.model.startsWith('models/')) {
          updatedConfig.model = updatedConfig.model.replace(/^models\//, '');
        }
      }

      const next: SettingsState = {
        ...state,
        settings: {
          ...state.settings,
          [provider]: {
            ...state.settings[provider],
            ...updatedConfig,
          },
        },
      };
      persist(next);
      return { settings: next.settings };
    });
  },

  updateImageSettings: config => {
    set(state => {
      const next: SettingsState = {
        ...state,
        settings: {
          ...state.settings,
          images: { ...state.settings.images, ...config },
        },
      };
      persist(next);
      return { settings: next.settings };
    });
  },

  setDefaultProvider: provider => {
    set(state => {
      const next: SettingsState = { ...state, settings: { ...state.settings, defaultProvider: provider } };
      persist(next);
      return { settings: next.settings };
    });
  },

  setFallbackProvider: provider => {
    set(state => {
      const next: SettingsState = { ...state, settings: { ...state.settings, fallbackProvider: provider } };
      persist(next);
      return { settings: next.settings };
    });
  },

  setRememberKeys: remember => {
    set(state => {
      persist({ ...state, rememberKeys: remember });
      return { rememberKeys: remember };
    });
  },

  setConnectionMode: mode => {
    const normalized = normalizeConnectionMode(mode);
    set(state => {
      persist({ ...state, connectionMode: normalized });
      return { connectionMode: normalized };
    });
  },

  setContextReuse: value => {
    set(state => {
      persist({ ...state, contextReuse: value });
      return { contextReuse: value };
    });
  },

  setPromptCaching: value => {
    set(state => {
      persist({ ...state, promptCaching: value });
      return { promptCaching: value };
    });
  },

  setQualityGate: value => {
    set(state => {
      persist({ ...state, qualityGate: value });
      return { qualityGate: value };
    });
  },

  setContextDepth: value => {
    const normalized = normalizeContextDepth(value);
    set(state => {
      persist({ ...state, contextDepth: normalized });
      return { contextDepth: normalized };
    });
  },

  setContinuityStructural: value => {
    set(state => {
      persist({ ...state, continuityStructural: value });
      return { continuityStructural: value };
    });
  },

  setContinuityLlm: value => {
    set(state => {
      persist({ ...state, continuityLlm: value });
      return { continuityLlm: value };
    });
  },

  setFinaleLlm: value => {
    set(state => {
      persist({ ...state, finaleLlm: value });
      return { finaleLlm: value };
    });
  },

  setSummaryLlm: value => {
    set(state => {
      persist({ ...state, summaryLlm: value });
      return { summaryLlm: value };
    });
  },

  setBibleAutoCompaction: value => {
    set(state => {
      persist({ ...state, bibleAutoCompaction: value });
      return { bibleAutoCompaction: value };
    });
  },

  setBibleCompactionInterval: value => {
    const normalized = normalizeBibleCompactionInterval(value);
    set(state => {
      persist({ ...state, bibleCompactionInterval: normalized });
      return { bibleCompactionInterval: normalized };
    });
  },

  setDefaultStageChannel: value => {
    const defaultStageChannel = normalizeDefaultStageChannel(value);
    set(state => {
      persist({ ...state, defaultStageChannel });
      return { defaultStageChannel };
    });
  },

  setChatOpenMode: value => {
    const chatOpenMode = normalizeChatOpenMode(value);
    set(state => {
      persist({ ...state, chatOpenMode });
      return { chatOpenMode };
    });
  },

  setChatDockWidth: value => {
    const chatDockWidth = clampChatDockWidth(value);
    set(state => {
      persist({ ...state, chatDockWidth });
      return { chatDockWidth };
    });
  },

  setPauseBeforeRevision: value => {
    set(state => {
      persist({ ...state, pauseBeforeRevision: value });
      return { pauseBeforeRevision: value };
    });
  },

  setHumanizationLevel: value => {
    set(state => {
      persist({ ...state, humanizationLevel: normalizeHumanizationLevel(value) });
      return { humanizationLevel: normalizeHumanizationLevel(value) };
    });
  },

  setParallelAnalysis: value => {
    set(state => {
      persist({ ...state, parallelAnalysis: value });
      return { parallelAnalysis: value };
    });
  },

  setModelDebug: patch => {
    set(state => {
      const modelDebug = normalizeModelDebug({ ...state.modelDebug, ...patch });
      persist({ ...state, modelDebug });
      return { modelDebug };
    });
  },

  toggleModelDebugAgent: agentId => {
    set(state => {
      const has = state.modelDebug.agents.includes(agentId);
      const agents = has
        ? state.modelDebug.agents.filter(id => id !== agentId)
        : [...state.modelDebug.agents, agentId];
      const modelDebug: ModelDebugSettings = { ...state.modelDebug, agents };
      persist({ ...state, modelDebug });
      return { modelDebug };
    });
  },

  rememberAgentModel: (agentId, route) => {
    set(state => {
      const agentModels = normalizeAgentModels({ ...state.agentModels, [agentId]: route });
      persist({ ...state, agentModels });
      return { agentModels };
    });
  },

  forgetAgentModel: agentId => {
    set(state => {
      const next = { ...state.agentModels };
      delete next[agentId];
      persist({ ...state, agentModels: next });
      return { agentModels: next };
    });
  },

  setProviderTokenSaving: (provider, value) => {
    set(state => {
      const tokenSavingByProvider = { ...state.tokenSavingByProvider };
      if (value) {
        tokenSavingByProvider[provider] = { ...value };
      } else {
        // `null` — вернуть провайдера к дефолтам: ключ удаляется, копии дефолтов
        // в карте не остаётся (иначе значение жило бы в двух местах).
        delete tokenSavingByProvider[provider];
      }
      persist({ ...state, tokenSavingByProvider });
      return { tokenSavingByProvider };
    });
  },

  setExternalPromptGlobal: template => {
    set(state => {
      const externalPromptTemplate: ExternalPromptTemplates = {
        ...state.externalPromptTemplate,
        global: template,
      };
      persist({ ...state, externalPromptTemplate });
      return { externalPromptTemplate };
    });
  },

  setExternalPromptForChat: (chatId, template) => {
    set(state => {
      const externalPromptTemplate: ExternalPromptTemplates = {
        ...state.externalPromptTemplate,
        perChat: { ...state.externalPromptTemplate.perChat, [chatId]: template },
      };
      persist({ ...state, externalPromptTemplate });
      return { externalPromptTemplate };
    });
  },

  resetExternalPromptForChat: chatId => {
    set(state => {
      const perChat = { ...state.externalPromptTemplate.perChat };
      delete perChat[chatId];
      const externalPromptTemplate: ExternalPromptTemplates = {
        ...state.externalPromptTemplate,
        perChat,
      };
      persist({ ...state, externalPromptTemplate });
      return { externalPromptTemplate };
    });
  },

  setExternalPromptForAgent: (agentId, template) => {
    set(state => {
      const externalPromptTemplate: ExternalPromptTemplates = {
        ...state.externalPromptTemplate,
        perAgent: { ...state.externalPromptTemplate.perAgent, [agentId]: template },
      };
      persist({ ...state, externalPromptTemplate });
      return { externalPromptTemplate };
    });
  },

  resetExternalPromptForAgent: agentId => {
    set(state => {
      const perAgent = { ...state.externalPromptTemplate.perAgent };
      delete perAgent[agentId];
      const externalPromptTemplate: ExternalPromptTemplates = {
        ...state.externalPromptTemplate,
        perAgent,
      };
      persist({ ...state, externalPromptTemplate });
      return { externalPromptTemplate };
    });
  },

  getExternalPromptTemplate: (chatId, agentId) => {
    const { global: globalTemplate, perChat, perAgent } = get().externalPromptTemplate;
    // Приоритет: агент важнее чата — у JSON-агентов своя строгая рамка.
    if (agentId && perAgent[agentId] && validateExternalPromptTemplate(perAgent[agentId]).ok) {
      return perAgent[agentId];
    }
    if (chatId && perChat[chatId] && validateExternalPromptTemplate(perChat[chatId]).ok) {
      return perChat[chatId];
    }
    return globalTemplate || DEFAULT_EXTERNAL_PROMPT_TEMPLATE;
  },

  setBriefPromptTemplate: template => {
    const briefPromptTemplate = normalizeOptionalTemplate(template);
    set(state => {
      persist({ ...state, briefPromptTemplate });
      return { briefPromptTemplate };
    });
  },

  setStylePromptTemplate: template => {
    const stylePromptTemplate = normalizeOptionalTemplate(template);
    set(state => {
      persist({ ...state, stylePromptTemplate });
      return { stylePromptTemplate };
    });
  },

  resetBriefPromptTemplate: () => {
    set(state => {
      persist({ ...state, briefPromptTemplate: null });
      return { briefPromptTemplate: null };
    });
  },

  resetStylePromptTemplate: () => {
    set(state => {
      persist({ ...state, stylePromptTemplate: null });
      return { stylePromptTemplate: null };
    });
  },

  setGenrePromptTemplate: template => {
    const genrePromptTemplate = normalizeOptionalTemplate(template);
    set(state => {
      persist({ ...state, genrePromptTemplate });
      return { genrePromptTemplate };
    });
  },

  resetGenrePromptTemplate: () => {
    set(state => {
      persist({ ...state, genrePromptTemplate: null });
      return { genrePromptTemplate: null };
    });
  },

  importExternalPromptTemplates: payload => {
    set(state => {
      const externalPromptTemplate = payload.externalPromptTemplate
        ? normalizeExternalPromptTemplates(payload.externalPromptTemplate)
        : state.externalPromptTemplate;
      const briefPromptTemplate =
        'briefPromptTemplate' in payload
          ? normalizeOptionalTemplate(payload.briefPromptTemplate)
          : state.briefPromptTemplate;
      const stylePromptTemplate =
        'stylePromptTemplate' in payload
          ? normalizeOptionalTemplate(payload.stylePromptTemplate)
          : state.stylePromptTemplate;
      const genrePromptTemplate =
        'genrePromptTemplate' in payload
          ? normalizeOptionalTemplate(payload.genrePromptTemplate)
          : state.genrePromptTemplate;
      persist({
        ...state,
        externalPromptTemplate,
        briefPromptTemplate,
        stylePromptTemplate,
        genrePromptTemplate,
      });
      return {
        externalPromptTemplate,
        briefPromptTemplate,
        stylePromptTemplate,
        genrePromptTemplate,
      };
    });
  },

  exportNonSecretSettings: () => {
    const state = get();
    const providers: NonSecretSettings['providers'] = {};
    for (const p of PROVIDERS) {
      // Только модель: адрес подключения остаётся на своём устройстве.
      providers[p] = { model: state.settings[p].model };
    }
    return {
      connectionMode: state.connectionMode,
      contextReuse: state.contextReuse,
      promptCaching: state.promptCaching,
      qualityGate: state.qualityGate,
      contextDepth: state.contextDepth,
      continuityStructural: state.continuityStructural,
      continuityLlm: state.continuityLlm,
      finaleLlm: state.finaleLlm,
      summaryLlm: state.summaryLlm,
      bibleAutoCompaction: state.bibleAutoCompaction,
      bibleCompactionInterval: state.bibleCompactionInterval,
      defaultStageChannel: state.defaultStageChannel,
      chatOpenMode: state.chatOpenMode,
      chatDockWidth: state.chatDockWidth,
      pauseBeforeRevision: state.pauseBeforeRevision,
      defaultProvider: state.settings.defaultProvider,
      fallbackProvider: state.settings.fallbackProvider,
      providers,
    };
  },

  importNonSecretSettings: payload => {
    if (!payload || typeof payload !== 'object') return;
    const raw = payload as Record<string, unknown>;

    set(state => {
      const patch: Partial<SettingsState> = {};

      if (raw.connectionMode !== undefined) {
        patch.connectionMode = normalizeConnectionMode(raw.connectionMode);
      }
      for (const key of [
        'contextReuse',
        'promptCaching',
        'qualityGate',
        'continuityStructural',
        'continuityLlm',
        'finaleLlm',
        'summaryLlm',
        'bibleAutoCompaction',
        'pauseBeforeRevision',
      ] as const) {
        if (typeof raw[key] === 'boolean') patch[key] = raw[key] as boolean;
      }
      if (raw.defaultStageChannel !== undefined) {
        patch.defaultStageChannel = normalizeDefaultStageChannel(raw.defaultStageChannel);
      }
      if (raw.chatOpenMode !== undefined) {
        patch.chatOpenMode = normalizeChatOpenMode(raw.chatOpenMode);
      }
      if (raw.chatDockWidth !== undefined) {
        patch.chatDockWidth = clampChatDockWidth(raw.chatDockWidth);
      }
      if (raw.contextDepth !== undefined) {
        patch.contextDepth = normalizeContextDepth(raw.contextDepth);
      }
      if (raw.bibleCompactionInterval !== undefined) {
        patch.bibleCompactionInterval = normalizeBibleCompactionInterval(
          raw.bibleCompactionInterval
        );
      }

      // Провайдеры: копируем только не-секретные поля, apiKey оставляем текущий.
      // `baseUrl`/`customEndpoint` из файла **не принимаются никогда**: адрес
      // подключения решает, куда уйдёт ключ и текст главы, а файл импорта —
      // недоверенный ввод (см. `NonSecretSettings`).
      let settings = state.settings;
      const rawProviders = raw.providers;
      if (rawProviders && typeof rawProviders === 'object') {
        const merged: ApiSettings = { ...settings };
        for (const p of PROVIDERS) {
          const cfg = (rawProviders as Record<string, unknown>)[p];
          if (!cfg || typeof cfg !== 'object') continue;
          const source = cfg as Record<string, unknown>;
          const next = { ...merged[p] };
          if (typeof source.model === 'string') next.model = source.model;
          merged[p] = next;
        }
        settings = merged;
      }
      if (
        typeof raw.defaultProvider === 'string' &&
        PROVIDERS.includes(raw.defaultProvider as LLMProvider)
      ) {
        settings = { ...settings, defaultProvider: raw.defaultProvider as LLMProvider };
      }
      const fallback = raw.fallbackProvider;
      if (
        fallback === 'none' ||
        (typeof fallback === 'string' && PROVIDERS.includes(fallback as LLMProvider))
      ) {
        settings = { ...settings, fallbackProvider: fallback as LLMProvider | 'none' };
      }
      patch.settings = settings;

      persist({ ...state, ...patch } as SettingsState);
      return patch;
    });
  },

  hasKeyForProvider: provider => {
    // У локального провайдера нет ключа: он «настроен», когда выбрана модель
    // (адрес всегда валиден — есть фолбэк на Ollama по умолчанию).
    if (provider === 'local') {
      return get().settings.local.model.trim().length > 0;
    }
    const key = get().settings[provider]?.apiKey;
    return typeof key === 'string' && key.trim().length > 0;
  },

  getActiveConfig: () => {
    const state = get().settings;
    const provider = state.defaultProvider;
    return {
      provider,
      config: state[provider],
    };
  },

  getFallbackConfig: () => {
    const state = get().settings;
    if (state.fallbackProvider === 'none' || state.fallbackProvider === state.defaultProvider) {
      return null;
    }
    const fallback = state.fallbackProvider;
    return {
      provider: fallback,
      config: state[fallback],
    };
  },
}));
