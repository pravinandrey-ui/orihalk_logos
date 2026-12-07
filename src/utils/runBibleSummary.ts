/**
 * Сводка «что случилось с Библией за прогон».
 *
 * Считается по агрегату `useRunStore.runEntities` — журналу факта: диффы уже
 * применены по главам (`applyEntityDiff`), здесь только счётчики для карточки.
 * Второго пути записи Библии нет и не появляется.
 */
import { isPlotLineClosedStatus } from '../types/entities';
import { countLabel } from './pluralize';
import type { RunEntities } from '../stores/useRunStore';

interface RunBibleSummary {
  charactersCreated: number;
  charactersUpdated: number;
  locations: number;
  items: number;
  /** Сколько линий закрыто (`resolved` / `abandoned`). */
  plotLinesClosed: number;
  plotLinesOpened: number;
  /** Сколько обновлений вообще (персонажи, локации, предметы, линии). */
  updates: number;
  /** Главы, принёсшие изменения — для подписи «за N глав». */
  chapters: number;
  /** Всего записей: ноль означает «Библия не менялась». */
  total: number;
}

const EMPTY: RunBibleSummary = {
  charactersCreated: 0,
  charactersUpdated: 0,
  locations: 0,
  items: 0,
  plotLinesClosed: 0,
  plotLinesOpened: 0,
  updates: 0,
  chapters: 0,
  total: 0,
};

/**
 * Счётчики по категориям. `null` — прогон ещё не трогал Библию: карточку не
 * рисуем, а не показываем нули, которые читаются как «ничего не изменилось».
 */
export function summarizeRunEntities(run: RunEntities | null): RunBibleSummary | null {
  if (!run) return null;
  const diff = run.diff;

  const charactersCreated = diff.charactersToCreate.length;
  const charactersUpdated = diff.charactersToUpdate.length;
  const locations = diff.locationsToCreate.length + diff.locationsToUpdate.length;
  const items = diff.itemsToCreate.length + diff.itemsToUpdate.length;
  const plotLinesClosed = diff.plotLinesToUpdate.filter(update =>
    isPlotLineClosedStatus(update.status)
  ).length;
  const plotLinesOpened = diff.plotLinesToCreate.filter(
    line => !isPlotLineClosedStatus(line.status)
  ).length;

  const updates =
    charactersUpdated +
    diff.locationsToUpdate.length +
    diff.itemsToUpdate.length +
    diff.plotLinesToUpdate.length;

  const summary: RunBibleSummary = {
    charactersCreated,
    charactersUpdated,
    locations,
    items,
    plotLinesClosed,
    plotLinesOpened,
    updates,
    chapters: run.chapters.length,
    total:
      charactersCreated +
      charactersUpdated +
      locations +
      items +
      diff.plotLinesToCreate.length +
      diff.plotLinesToUpdate.length,
  };

  return summary.total === 0 ? { ...EMPTY, chapters: summary.chapters } : summary;
}

/** Подпись строки: «+3 персонажа · 5 обновлений · 1 линия закрыта». */
export function describeRunBible(summary: RunBibleSummary): string {
  const parts: string[] = [];
  if (summary.charactersCreated > 0) {
    parts.push(`+${countLabel(summary.charactersCreated, ['персонаж', 'персонажа', 'персонажей'])}`);
  }
  if (summary.updates > 0) {
    parts.push(countLabel(summary.updates, ['обновление', 'обновления', 'обновлений']));
  }
  if (summary.plotLinesClosed > 0) {
    parts.push(
      countLabel(summary.plotLinesClosed, ['линия закрыта', 'линии закрыты', 'линий закрыто'])
    );
  }
  if (summary.plotLinesOpened > 0) {
    parts.push(
      countLabel(summary.plotLinesOpened, ['линия открыта', 'линии открыты', 'линий открыто'])
    );
  }
  return parts.length > 0 ? parts.join(' · ') : 'Библия не менялась';
}
