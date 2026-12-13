/**
 * Маршрут модели этапа: какой провайдер и какая модель отвечают за этап.
 *
 * Модуль чистый (без React): читает настройки API и пайплайн книги, но не
 * меняет их. Им пользуются транспорт (`runner/call.ts`), диспетчер этапов
 * (`runner/stageRunner.ts`), валидатор и конструктор пайплайнов — поэтому
 * правило «какая модель у этапа» записано ровно один раз.
 *
 * Правило для ручных кнопок: у агента может быть несколько этапов с разными
 * моделями, поэтому вне пайплайна берётся модель **первого включённого** этапа
 * с этим агентом (`resolveAgentModelRoute`). Внутри этапа модель задаёт сам
 * этап.
 */

import type { LLMProvider, ProviderConfig } from '../types/api';
import type { Book } from '../types/book';
import type { PipelineStage, PipelineStageKind, StageModelRoute } from '../types/pipeline';
import { useSettingsStore } from '../stores/useSettingsStore';
import { resolveEffectivePipeline } from './pipelineResolve';
import { PROVIDER_SHORT_LABELS } from '../data/providers';

/** Готовая цель вызова: провайдер и его конфиг (модель уже подменена). */
export interface CallTarget {
  provider: LLMProvider;
  config: ProviderConfig;
}

/** Резолвнутый маршрут вызова: с чем идём в провайдера и что на резерве. */
export interface CallRoute {
  primary: CallTarget;
  fallback: CallTarget | null;
  /**
   * true — основная модель выбрана этапом явно. Тогда провал обеих попыток
   * нельзя «тихо» подменять: этап уходит во внешний чат.
   */
  explicit: boolean;
  /**
   * Температура этапа под книгу (`PipelineStage.temperature`). Не задана —
   * раннер берёт `agent.temperature`; здесь `undefined` значит «как у агента».
   */
  temperature?: number;
  /**
   * Наблюдатель фактически ответившей цели (primary или fallback). Нужен
   * провенансу: `StageRunMeta` собирается после вызова, и без обратной связи
   * показывал бы основную модель даже когда ответил резерв. Опционален, чтобы
   * не менять публичные сигнатуры вызовов.
   */
  onActualTarget?: (target: CallTarget) => void;
}

/** Маршрут агента: основная и резервная модели (`null` — «как в настройках»). */
interface ResolvedStageRoute {
  primary: StageModelRoute | null;
  fallback: StageModelRoute | null;
  /** Температура этапа под книгу; `undefined` — как у агента. */
  temperature?: number;
}

/**
 * Ошибка «выбранная этапом модель недоступна». Отдельный тип нужен, чтобы
 * этап деградировал во внешний чат (`needsExternal`), а не показывал сбой и не
 * подменял модель молча.
 */
export class ModelRouteUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModelRouteUnavailableError';
  }
}

/** Проверка типа ошибки без `instanceof` (ошибка может пройти через обёртки). */
export function isModelRouteUnavailable(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const name = (error as { name?: unknown }).name;
  return error instanceof ModelRouteUnavailableError || name === 'ModelRouteUnavailableError';
}

/** Маршрут конкретного этапа: без выбора — обе части «как в настройках». */
export function resolveStageModelRoute(stage: PipelineStage): ResolvedStageRoute {
  return {
    primary: stage.model ?? null,
    fallback: stage.fallbackModel ?? null,
    temperature: stage.temperature,
  };
}

/**
 * Маршрут агента для ручных запусков.
 *
 * Приоритет: маршрут этапа, **переданный явно** (`stageRunner` отдаёт `route`
 * аргументом) → запомненная модель агента (`agentModels[agentId]`) → первый
 * включённый этап эффективного пайплайна книги с этим агентом → глобальные
 * настройки.
 *
 * Почему так: модель этапа принадлежит пайплайну, поэтому внутри прогона она
 * сильнее любой настройки агента. Запомненная модель — единственное новое место
 * правды, и читает его только эта функция: второго способа сменить модель у
 * агента без этапа нет.
 */
export function resolveAgentModelRoute(
  agentId: string,
  book: Book | null | undefined
): ResolvedStageRoute {
  const remembered = useSettingsStore.getState().agentModels[agentId];
  if (remembered) return { primary: remembered, fallback: null };

  const stage = resolveEffectivePipeline(book).stages.find(
    candidate => candidate.enabled && candidate.agentId === agentId
  );
  return stage ? resolveStageModelRoute(stage) : { primary: null, fallback: null };
}

/** Готовый маршрут вызова для агента — одна строка в местах вызова модели. */
export function agentCallRoute(agentId: string, book: Book | null | undefined): CallRoute {
  return resolveCallRoute(resolveAgentModelRoute(agentId, book));
}

/**
 * Цель вызова по маршруту: конфиг провайдера из настроек с подменённой моделью.
 * Для локального провайдера `baseUrl` остаётся из настроек.
 */
export function toCallTarget(route: StageModelRoute): CallTarget {
  const settings = useSettingsStore.getState().settings;
  const base = settings[route.provider];
  const model = route.model?.trim();
  return {
    provider: route.provider,
    config: model ? { ...base, model } : { ...base },
  };
}

/**
 * Доступен ли маршрут прямо сейчас: у локального сервера нет ключа — проверяем
 * непустую модель, у остальных — непустой ключ. `null` (маршрута нет) — false:
 * доступность глобального провайдера проверяет вызывающий код.
 */
export function hasRouteCredentials(route: StageModelRoute | null): boolean {
  if (!route) return false;
  const { settings } = useSettingsStore.getState();
  if (route.provider === 'local') {
    const model = route.model?.trim() || settings.local.model.trim();
    return model.length > 0;
  }
  const key = settings[route.provider]?.apiKey;
  return typeof key === 'string' && key.trim().length > 0;
}

/**
 * Итоговый маршрут вызова: отсутствующие части добираются глобальными
 * настройками, резерв этапа важнее глобального. Резерв не может совпасть с
 * основной моделью — иначе это не резерв.
 */
export function resolveCallRoute(route: ResolvedStageRoute | null): CallRoute {
  const { getActiveConfig, getFallbackConfig } = useSettingsStore.getState();
  const explicitRoute = route?.primary ?? null;
  const primary = explicitRoute ? toCallTarget(explicitRoute) : getActiveConfig();

  let fallback: CallTarget | null = null;
  if (route?.fallback) {
    fallback = toCallTarget(route.fallback);
  } else if (!explicitRoute) {
    // Без своей модели этап ведёт себя как раньше: глобальный резерв.
    fallback = getFallbackConfig();
  }

  if (
    fallback &&
    fallback.provider === primary.provider &&
    fallback.config.model === primary.config.model
  ) {
    fallback = null;
  }

  return { primary, fallback, explicit: !!explicitRoute, temperature: route?.temperature };
}

/**
 * Человекочитаемая подпись маршрута для сводки в карточке этапа:
 * «Локальная · qwen2.5:7b», «OpenRouter · deepseek/deepseek-chat:free».
 */
export function describeStageRoute(route: StageModelRoute | null | undefined): string {
  if (!route) return 'как в настройках';
  const { settings } = useSettingsStore.getState();
  const providerLabel = ROUTE_PROVIDER_LABELS[route.provider];
  const model = route.model?.trim() || settings[route.provider]?.model?.trim();
  return model ? `${providerLabel} · ${model}` : providerLabel;
}

/** Подписи провайдеров для маршрута этапа — общий справочник (`data/providers`). */
export const ROUTE_PROVIDER_LABELS: Record<LLMProvider, string> = PROVIDER_SHORT_LABELS;

/**
 * Рекомендация для карточки этапа: какую модель и какой канал выбрать.
 *
 * Это ориентир, а не запрет: сильная модель на плане/финале и быстрая на прозе
 * обычно дают лучший результат за те же деньги. Для внешнего чата рекомендация
 * меняется — там важна не модель, а размер контекста и ручная правка.
 */
export function stageModelRecommendation(stage: Pick<PipelineStage, 'kind' | 'mode'>): string {
  const byKind: Record<PipelineStageKind, string> = {
    plan: 'План: модель с сильным рассуждением, температура 0.3–0.5. В чат — если API не держит структуру.',
    prose: 'Текст: быстрая модель с сильным русским, температура 0.7–0.8. В чат — для больших правок.',
    world: 'Мир: точная JSON-модель, температура 0.1–0.2. В чат — только если API не отвечает.',
    analysis: 'Критика: сильная модель, низкая температура. В чат — для второго мнения.',
    revision: 'Ревизия: сильная модель, низкая температура. В чат — для ручной правки.',
  };
  const base = byKind[stage.kind] ?? 'Модель этапа: как в настройках API.';
  if (stage.mode === 'external') {
    return `${base} Сейчас выбран внешний чат: промпт копируется вручную, API не тратится.`;
  }
  if (stage.mode === 'auto') {
    return `${base} Авто: API, если есть ключ/адрес, иначе внешний чат.`;
  }
  return base;
}
