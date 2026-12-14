import { LLMProvider } from '../../types/api';
import { FetchedModel } from '../../utils/modelFetcher';
import { OPENROUTER_DEFAULT_MODEL } from '../../stores/useSettingsStore';

/**
 * Стартовый каталог моделей: показывается до запроса к API провайдера.
 *
 * Пометки `isFree` здесь больше нет: OpenRouter — обычный провайдер, в списке
 * платные и бесплатные модели на равных, а цена показывается по тарифу
 * источника, а не бейджем «бесплатно».
 */
export const DEFAULT_CURATED_MODELS: Record<LLMProvider, FetchedModel[]> = {
  openrouter: [
    {
      id: 'anthropic/claude-3.5-sonnet',
      name: 'Anthropic: Claude 3.5 Sonnet',
      description: 'Эталон литературного слога и драматургии',
      tag: 'Рекомендуется',
    },
    {
      id: 'openai/gpt-4o',
      name: 'OpenAI: GPT-4o',
      description: 'Сбалансированная мощь и креативность',
      tag: 'Флагман',
    },
    {
      id: 'deepseek/deepseek-chat',
      name: 'DeepSeek: V3 Chat',
      description: 'Превосходный русский язык, логика и динамика',
      tag: 'Хит',
    },
    {
      id: 'google/gemini-2.0-flash-001',
      name: 'Google: Gemini 2.0 Flash',
      description: 'Сверхвысокая скорость генерации и актуальные знания',
      tag: 'Быстрая',
    },
    {
      id: 'meta-llama/llama-3.3-70b-instruct',
      name: 'Meta: Llama 3.3 70B Instruct',
      description: 'Флагман открытого ИИ. Отличная художественная проза',
    },
    {
      id: 'deepseek/deepseek-r1',
      name: 'DeepSeek: R1 Reasoner',
      description: 'Продвинутое рассуждение для сложных сюжетов',
      tag: 'Рассуждения',
    },
    {
      id: 'qwen/qwen-2.5-72b-instruct',
      name: 'Qwen: 2.5 72B Instruct',
      description: 'Богатый литературный словарный запас',
      tag: 'Проза',
    },
    {
      id: 'mistralai/mistral-large',
      name: 'Mistral: Large',
      description: 'Чёткие инструкции и аккуратный стиль',
      tag: 'Точность',
    },
  ],
  opencodeGo: [
    {
      id: 'deepseek-v4.1-flash',
      name: 'DeepSeek V4.1 Flash',
      description: 'Быстрая и дешёвая модель OpenCode Go для прозы и структуры',
      tag: 'Рекомендуется',
    },
    {
      id: 'kimi-k3',
      name: 'Kimi K3',
      description: 'Длинный контекст и аккуратная русская проза',
    },
    {
      id: 'glm-5.3',
      name: 'GLM-5.3',
      description: 'Сильная логика и диалоги',
    },
    {
      id: 'qwen3.8-max',
      name: 'Qwen3.8 Max',
      description: 'Большой контекст, богатый словарь',
    },
    {
      id: 'minimax-m3',
      name: 'MiniMax-M3',
      description: 'Быстрая модель для черновиков и ревизии',
    },
    {
      id: 'hy4',
      name: 'Hy4',
      description: 'Лёгкая модель OpenCode Go',
    },
  ],
  openai: [
    { id: 'gpt-4o', name: 'GPT-4o', description: 'Флагман OpenAI: сбалансированная мощь и креативность', tag: 'Флагман' },
    { id: 'gpt-4o-mini', name: 'GPT-4o Mini', description: 'Быстрая, экономичная модель с высоким качеством', tag: 'Популярно' },
    { id: 'o3-mini', name: 'o3-mini', description: 'Новейшая модель логического мышления и анализа' },
    { id: 'o1-mini', name: 'o1-mini', description: 'Модель рассуждений для построения структуры' },
    { id: 'gpt-4-turbo', name: 'GPT-4 Turbo', description: 'Классическая высокоточная модель' },
  ],
  gemini: [
    { id: 'gemini-1.5-flash', name: 'Gemini 1.5 Flash', description: 'Основная высокоскоростная и стабильная модель Google', tag: 'Рекомендуется' },
    { id: 'gemini-1.5-pro', name: 'Gemini 1.5 Pro', description: 'Глубокий драматургический анализ и длинные главы', tag: 'Флагман' },
    { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash', description: 'Новое поколение Gemini 2.0 (высокая скорость и свежие знания)', tag: 'Популярно' },
    { id: 'gemini-2.0-flash-lite', name: 'Gemini 2.0 Flash Lite', description: 'Экономичная быстрая модель для простых запросов', tag: 'Lite' },
  ],
  deepseek: [
    { id: 'deepseek-chat', name: 'DeepSeek-V3 (deepseek-chat)', description: 'Флагманская модель для прозы, диалогов и структурирования', tag: 'Хит' },
    { id: 'deepseek-reasoner', name: 'DeepSeek-R1 (deepseek-reasoner)', description: 'Продвинутое логическое мышление и анализ драматургии', tag: 'Рассуждения' },
  ],
  anthropic: [
    { id: 'claude-3-7-sonnet-20250219', name: 'Claude 3.7 Sonnet', description: 'Новейшая гибридная модель с адаптивным мышлением и богатым языком', tag: 'New' },
    { id: 'claude-3-5-sonnet-20241022', name: 'Claude 3.5 Sonnet (v2)', description: 'Признанный эталон литературного слога и драматургии', tag: 'Рекомендуется' },
    { id: 'claude-3-5-haiku-20241022', name: 'Claude 3.5 Haiku', description: 'Сверхбыстрая и экономичная модель' },
    { id: 'claude-3-opus-20240229', name: 'Claude 3 Opus', description: 'Максимальная проработка персонажей и психологии' },
  ],
  // Локальный сервер: список моделей не курируем — тянем напрямую из источника.
  local: [],
};

interface ProviderMetadata {
  /** Заголовок формы выбранного источника (одна строка, без маркетинга). */
  name: string;
  /** Подпись таба и селекта — короткое имя источника. */
  tabTitle: string;
  link: string;
  defaultModel: string;
  placeholder: string;
  hint: string;
}

/**
 * Метаданные провайдеров: подписи, ссылки на получение ключей и модели по
 * умолчанию.
 *
 * Подсказки короткие и без условий: «только бесплатные модели» у OpenRouter
 * больше нет — провайдер обычный, отдаёт весь каталог, а стоимость показывает
 * подпись «бесплатно» по факту суффикса `:free` (цены в валюте в приложении нет:
 * учёт идёт в токенах).
 */
export const PROVIDER_METADATA: Record<LLMProvider, ProviderMetadata> = {
  openrouter: {
    name: 'OpenRouter',
    tabTitle: 'OpenRouter',
    link: 'https://openrouter.ai/keys',
    defaultModel: OPENROUTER_DEFAULT_MODEL,
    placeholder: 'sk-or-v1-...',
    hint: 'Единый доступ к десяткам моделей разных лабораторий — список приходит напрямую из API OpenRouter.',
  },
  opencodeGo: {
    name: 'OpenCode Go',
    tabTitle: 'OpenCode Go',
    link: 'https://opencode.ai/console',
    defaultModel: 'deepseek-v4.1-flash',
    placeholder: 'oc_sk_...',
    hint: 'Подписка OpenCode Go: модели через https://opencode.ai/inference/go/openai/v1. Нужен API-ключ OpenCode.',
  },
  openai: {
    name: 'OpenAI',
    tabTitle: 'OpenAI',
    link: 'https://platform.openai.com/api-keys',
    defaultModel: 'gpt-4o-mini',
    placeholder: 'sk-...',
    hint: 'Высокое качество логики, богатый выбор моделей в официальном каталоге OpenAI',
  },
  gemini: {
    name: 'Google Gemini',
    tabTitle: 'Gemini',
    link: 'https://aistudio.google.com/app/apikey',
    defaultModel: 'gemini-1.5-flash',
    placeholder: 'AIzaSy...',
    hint: 'Огромное контекстное окно, модели актуализируются через Google Generative Language API',
  },
  deepseek: {
    name: 'DeepSeek',
    tabTitle: 'DeepSeek',
    link: 'https://platform.deepseek.com/api_keys',
    defaultModel: 'deepseek-chat',
    placeholder: 'sk-...',
    hint: 'Экономичная и мощная модель с сильным русским языком',
  },
  anthropic: {
    name: 'Anthropic',
    tabTitle: 'Anthropic',
    link: 'https://console.anthropic.com/settings/keys',
    defaultModel: 'claude-3-5-sonnet-20241022',
    placeholder: 'sk-ant-...',
    hint: 'Лучший литературный стиль, связность и глубокая драматургия',
  },
  local: {
    name: 'Локальная LLM (Ollama / LM Studio / vLLM)',
    tabTitle: 'Локальная',
    link: 'https://ollama.com',
    defaultModel: '',
    placeholder: 'http://localhost:11434',
    hint: 'OpenAI-совместимый локальный сервер. Ключ не нужен — укажите адрес сервера ниже.',
  },
};

/**
 * Гейт выбора модели живёт в доменном справочнике (`data/providers`): это
 * чистое правило без React и без стора, поэтому его проверяют юнит-тесты.
 */
export { canSelectModel, type ModelGateInput } from '../../data/providers';
