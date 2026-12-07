import type { LLMProvider } from '../types/api';
import { useSettingsStore } from '../stores/useSettingsStore';

/**
 * Экономия токенов: четыре флага, которые читают потребители.
 *
 * Почему отдельный модуль-резолвер: раньше все четыре флага были глобальными, и
 * автор не мог выключить кэш префикса или параллельность только у локального
 * сервера — приходилось компромиссно выключать у всех. Теперь значение живёт
 * **либо в провайдере, либо в дефолте**, но не в двух местах одновременно, и
 * потребители читают только `resolveTokenSaving`.
 *
 * Правило «один факт — одно место» держится порядком разрешения: карта
 * провайдера накладывается на глобальные значения целиком (все четыре флага
 * разом), поэтому нельзя получить смесь «два флага от провайдера, два от
 * дефолта» — это сделало бы состояние необъяснимым в интерфейсе.
 */
export interface TokenSaving {
  /** Переиспользование истории диалога (экономит входящие токены). */
  contextReuse: boolean;
  /** Кэш префикса промпта: стабильная часть system-блока помечается кэшем. */
  promptCaching: boolean;
  /** Оценка ревизии критиком «до/после» — 1–2 лишних вызова на главу. */
  qualityGate: boolean;
  /** Параллельный анализ: у локального сервера часто ломает стрим и кэш. */
  parallelAnalysis: boolean;
}

/** Флаги в порядке показа: один список на стор, UI и тесты. */
export const TOKEN_SAVING_FLAGS = [
  'contextReuse',
  'promptCaching',
  'qualityGate',
  'parallelAnalysis',
] as const;

/**
 * Значения по умолчанию — общие для всех провайдеров, у которых нет своей карты.
 * Читаются прямо из стора: дублировать их константами значило бы завести второй
 * источник истины.
 */
export function defaultTokenSaving(): TokenSaving {
  const state = useSettingsStore.getState();
  return {
    contextReuse: state.contextReuse,
    promptCaching: state.promptCaching,
    qualityGate: state.qualityGate,
    parallelAnalysis: state.parallelAnalysis,
  };
}

/**
 * Действующие значения для провайдера: дефолты, а поверх них — карта провайдера,
 * если автор задал свои значения. `undefined`-поля карты не протекают: карта
 * пишется сеттером целиком.
 */
export function resolveTokenSaving(provider: LLMProvider): TokenSaving {
  const base = defaultTokenSaving();
  const override = useSettingsStore.getState().tokenSavingByProvider?.[provider];
  return override ? { ...base, ...override } : base;
}
