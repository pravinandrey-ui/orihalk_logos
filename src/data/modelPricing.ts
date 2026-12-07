import type { LLMProvider } from '../types/api';

/**
 * Ориентировочные тарифы курируемых моделей — **справка для выбора**, а не учёт.
 *
 * Учёт в приложении идёт только в токенах (`utils/tokenFormat.ts`): суммы в
 * валюте как счётчик расхода убраны целиком, потому что тариф меняется у
 * провайдера, а не у нас. Здесь же цена нужна ровно затем, чтобы автор видел
 * разницу между «сильной» и «дешёвой» моделью в момент выбора и не узнавал её
 * из чужой статьи. Поэтому у записи есть подпись (`note`) и общая оговорка
 * `MODEL_PRICING_DISCLAIMER`, а у моделей вне списка — `null` и честное
 * «цена у провайдера».
 *
 * Значения — доллары США за 1 млн токенов на момент замера: вход и ответ
 * отдельно, потому что у всех провайдеров ответ дороже входа.
 */
interface ModelPrice {
  /** Вход, USD за 1 млн токенов. */
  input: number;
  /** Ответ, USD за 1 млн токенов. */
  output: number;
  currency: 'USD';
  /** Чем модель выделяется по цене — одна короткая строка. */
  note: string;
}

/** Ключ тарифа: провайдер и id модели — как их отдаёт каталог. */
function priceKey(provider: LLMProvider, model: string): string {
  return `${provider}:${model.trim().toLowerCase()}`;
}

/**
 * Тарифы только для курируемого каталога (`DEFAULT_CURATED_MODELS`): у живой
 * выдачи цены нет, и придумывать её нельзя.
 */
export const MODEL_PRICING: Record<string, ModelPrice> = {
  'openrouter:anthropic/claude-3.5-sonnet': {
    input: 3,
    output: 15,
    currency: 'USD',
    note: 'дорогая, но лучший литературный слог',
  },
  'openrouter:openai/gpt-4o': {
    input: 2.5,
    output: 10,
    currency: 'USD',
    note: 'средняя цена, ровная проза и редактура',
  },
  'openrouter:deepseek/deepseek-chat': {
    input: 0.27,
    output: 1.1,
    currency: 'USD',
    note: 'дешевле всех при сильном русском',
  },
  'openrouter:google/gemini-2.0-flash-001': {
    input: 0.1,
    output: 0.4,
    currency: 'USD',
    note: 'самая дешёвая из быстрых',
  },
  'openrouter:meta-llama/llama-3.3-70b-instruct': {
    input: 0.12,
    output: 0.3,
    currency: 'USD',
    note: 'открытая модель, цена ниже средней',
  },
  'openrouter:deepseek/deepseek-r1': {
    input: 0.55,
    output: 2.19,
    currency: 'USD',
    note: 'дороже чата, потому что думает дольше',
  },
  'openrouter:qwen/qwen-2.5-72b-instruct': {
    input: 0.23,
    output: 0.4,
    currency: 'USD',
    note: 'дешёвая проза с богатым словарём',
  },
  'openrouter:mistralai/mistral-large': {
    input: 2,
    output: 6,
    currency: 'USD',
    note: 'средняя цена, аккуратные инструкции',
  },
  'openai:gpt-4o': {
    input: 2.5,
    output: 10,
    currency: 'USD',
    note: 'флагман OpenAI, средняя цена',
  },
  'openai:gpt-4o-mini': {
    input: 0.15,
    output: 0.6,
    currency: 'USD',
    note: 'дешёвая: черновики и служебные этапы',
  },
  'openai:gpt-4-turbo': {
    input: 10,
    output: 30,
    currency: 'USD',
    note: 'дорогая классика',
  },
  'gemini:gemini-1.5-flash': {
    input: 0.075,
    output: 0.3,
    currency: 'USD',
    note: 'самая дешёвая, большой контекст',
  },
  'gemini:gemini-1.5-pro': {
    input: 1.25,
    output: 5,
    currency: 'USD',
    note: 'дороже flash, глубже анализ',
  },
  'gemini:gemini-2.0-flash': {
    input: 0.1,
    output: 0.4,
    currency: 'USD',
    note: 'дешёвая и быстрая',
  },
  'gemini:gemini-2.0-flash-lite': {
    input: 0.075,
    output: 0.3,
    currency: 'USD',
    note: 'самая дешёвая для простых запросов',
  },
  'deepseek:deepseek-chat': {
    input: 0.27,
    output: 1.1,
    currency: 'USD',
    note: 'дешёвая, сильный русский язык',
  },
  'deepseek:deepseek-reasoner': {
    input: 0.55,
    output: 2.19,
    currency: 'USD',
    note: 'дешевле западных reasoner-моделей',
  },
  'anthropic:claude-3-7-sonnet-20250219': {
    input: 3,
    output: 15,
    currency: 'USD',
    note: 'дорогая: длинная проза и редактура',
  },
  'anthropic:claude-3-5-sonnet-20241022': {
    input: 3,
    output: 15,
    currency: 'USD',
    note: 'дорогая, эталон слога',
  },
  'anthropic:claude-3-5-haiku-20241022': {
    input: 0.8,
    output: 4,
    currency: 'USD',
    note: 'дешевле sonnet, годится для черновиков',
  },
  'anthropic:claude-3-opus-20240229': {
    input: 15,
    output: 75,
    currency: 'USD',
    note: 'самая дорогая в каталоге',
  },
};

/**
 * Тариф модели: `null` — цены нет, и панель честно говорит «цена у провайдера».
 * Локальные модели бесплатны по определению — это не тариф, а факт, поэтому у
 * них тоже `null` (своя подпись в панели).
 */
export function getModelPricing(provider: LLMProvider, model: string): ModelPrice | null {
  if (!model?.trim()) return null;
  return MODEL_PRICING[priceKey(provider, model)] ?? null;
}

/** Подпись цены: «≈ $3 / $15 за 1 млн токенов (вход / ответ)». */
export function formatModelPrice(price: ModelPrice): string {
  const fmt = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(2));
  return `≈ $${fmt(price.input)} / $${fmt(price.output)} за 1 млн токенов (вход / ответ)`;
}

/** Общая оговорка панели: тариф — у провайдера, здесь ориентир. */
export const MODEL_PRICING_DISCLAIMER = 'ориентировочно, тариф провайдера может отличаться';
