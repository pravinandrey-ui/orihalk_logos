import { useApiStatsStore } from '../stores/useApiStatsStore';
import type { BookSpend } from './bookSpend';

/**
 * Сводная статистика в бэкапе рабочего пространства: суммы без журнала.
 *
 * Вынесено из `workspaceTransfer.ts` по бюджету файла: перенос статистики —
 * отдельное решение (что выгружаем, что принимаем), а не часть формата книг.
 * Журнал вызовов живёт в extras бэкапа и остаётся опциональным.
 *
 * Все суммы — в токенах: денег в приложении нет, поэтому и в бэкапе их нет.
 */

/** Сводные показатели статистики в бэкапе (без журнала вызовов). */
export interface WorkspaceBackupStats {
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cachedPromptTokens: number;
  /** Экономия в токенах: кэш провайдера + внешние этапы. */
  savedTokens: number;
  externalRequests: number;
  externalTokens: number;
  externalSavedTokens: number;
  /**
   * Расход по книгам. Поле аддитивное: старые бэкапы его не имеют, и импорт
   * тогда оставляет текущий агрегат как есть.
   */
  byBook?: Record<string, BookSpend>;
}

/** Снимок стора статистики, нужный для выгрузки. */
type StatsSnapshot = Pick<
  ReturnType<typeof useApiStatsStore.getState>,
  | 'totalRequests'
  | 'successfulRequests'
  | 'failedRequests'
  | 'promptTokens'
  | 'completionTokens'
  | 'totalTokens'
  | 'cachedPromptTokens'
  | 'savedTokens'
  | 'externalRequests'
  | 'externalTokens'
  | 'externalSavedTokens'
  | 'byBook'
>;

/** Поля счётчиков в порядке переноса — их же принимает импорт. */
const COUNTER_KEYS = [
  'totalRequests',
  'successfulRequests',
  'failedRequests',
  'promptTokens',
  'completionTokens',
  'totalTokens',
  'cachedPromptTokens',
  'savedTokens',
  'externalRequests',
  'externalTokens',
  'externalSavedTokens',
] as const;

/**
 * Собирает блок `stats` конверта: только числа и агрегат по книгам. Агрегат
 * выгружается целиком — именно он, а не журнал из 30 записей, отвечает за
 * «Расход по книге» после импорта.
 */
export function buildBackupStats(state: StatsSnapshot): WorkspaceBackupStats {
  return {
    totalRequests: state.totalRequests,
    successfulRequests: state.successfulRequests,
    failedRequests: state.failedRequests,
    promptTokens: state.promptTokens,
    completionTokens: state.completionTokens,
    totalTokens: state.totalTokens,
    cachedPromptTokens: state.cachedPromptTokens,
    savedTokens: state.savedTokens,
    externalRequests: state.externalRequests,
    externalTokens: state.externalTokens,
    externalSavedTokens: state.externalSavedTokens,
    byBook: state.byBook,
  };
}

/**
 * Применяет блок `stats` из конверта. Возвращает `false`, если блока нет или он
 * не объект: старые бэкапы статистику не содержат, и тогда текущие суммы
 * остаются как есть.
 *
 * В блоке старого бэкапа лежат денежные поля (`totalCostUsd`,
 * `estimatedSavingsUsd`, `externalSavedUsd`). Они не читаются: полей больше нет
 * в контракте статистики, а лишние свойства просто игнорируются — архивных
 * миграций проект не делает.
 */
export function applyBackupStats(stats: unknown): boolean {
  if (!stats || typeof stats !== 'object') return false;
  const source = stats as Record<string, unknown>;
  const patch: Record<string, number> = {};
  for (const key of COUNTER_KEYS) {
    const value = source[key];
    if (typeof value === 'number' && Number.isFinite(value)) patch[key] = value;
  }
  const byBook = source.byBook;
  useApiStatsStore.setState({
    ...patch,
    ...(byBook && typeof byBook === 'object' && !Array.isArray(byBook)
      ? { byBook: byBook as Record<string, BookSpend> }
      : {}),
  });
  return true;
}
