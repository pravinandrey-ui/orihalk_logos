import { canonicalizeGenres } from '../../../data/genreAliases';
import type { LibraryOverlay } from '../../../utils/catalogOverlay';
import type { GenreRow } from './types';

/**
 * Массовые операции над выбором в Библиотеке.
 *
 * Функции — чистые: получают текущий оверлей, строки и набор имён, возвращают
 * **новый** оверлей. Применение (в стор через `applyOverlay`) остаётся за UI,
 * поэтому массовые операции легко покрыть юнит-тестами без React, а история
 * отмены работает автоматически: любая замена оверлея попадает в стек.
 *
 * Массовые операции есть только у жанров: манеры (пресеты) удаляются поштучно и
 * своим набором действий в своей вкладке. «Удалить» убирает только **свои**
 * жанры, канон справочника пользователь не удаляет.
 */

interface BulkOutcome {
  overlay: LibraryOverlay;
  /** Сколько записей реально изменилось. */
  changed: number;
  /** Сколько выбранных записей операция не затронула (например, канон при удалении). */
  skipped: number;
}

/** Приводит набор имён к валидным строкам (защита от пустых кликов по чекбоксам). */
function cleanNames(names: Iterable<string>): Set<string> {
  const result = new Set<string>();
  for (const name of names) {
    const trimmed = typeof name === 'string' ? name.trim() : '';
    if (trimmed) result.add(trimmed);
  }
  return result;
}

type GenreBulkAction =
  | { kind: 'hide' }
  | { kind: 'show' }
  | { kind: 'remove' }
  | { kind: 'popular'; popular: boolean };

/** Массовая операция над жанрами: скрыть / показать / удалить свои / полка «Популярные». */
export function applyGenreBulkAction(
  overlay: LibraryOverlay,
  rows: GenreRow[],
  names: Iterable<string>,
  action: GenreBulkAction,
  defaultPopular: string[] = []
): BulkOutcome {
  const selected = cleanNames(names);
  if (selected.size === 0) return { overlay, changed: 0, skipped: 0 };

  const byName = new Map(rows.map(row => [row.name, row]));
  const next: LibraryOverlay = { ...overlay };
  let changed = 0;
  let skipped = 0;

  if (action.kind === 'hide' || action.kind === 'show') {
    const hidden = new Set(overlay.hiddenGenres);
    for (const name of selected) {
      if (!byName.has(name)) {
        skipped += 1;
        continue;
      }
      const before = hidden.size;
      if (action.kind === 'hide') hidden.add(name);
      else hidden.delete(name);
      if (hidden.size !== before) changed += 1;
    }
    next.hiddenGenres = Array.from(hidden);
    return { overlay: next, changed, skipped };
  }

  if (action.kind === 'remove') {
    const removable = new Set(rows.filter(row => row.custom).map(row => row.name));
    const targets = Array.from(selected).filter(name => removable.has(name));
    skipped = selected.size - targets.length;
    if (targets.length === 0) return { overlay, changed: 0, skipped };

    const targetSet = new Set(targets);
    next.customGenres = overlay.customGenres.filter(name => !targetSet.has(name));
    next.hiddenGenres = overlay.hiddenGenres.filter(name => !targetSet.has(name));
    next.genreDetails = Object.fromEntries(
      Object.entries(overlay.genreDetails).filter(([name]) => !targetSet.has(name))
    );
    // Своя полка «Популярные» не должна помнить удалённый жанр. `null` (полки
    // нет) не превращаем в пустой массив: это разные состояния.
    if (overlay.popularGenres) {
      next.popularGenres = overlay.popularGenres.filter(name => !targetSet.has(name));
    }
    return { overlay: next, changed: targets.length, skipped };
  }

  // База для полки: явное переопределение пользователя либо встроенный список.
  const base = canonicalizeGenres(
    overlay.popularGenres && overlay.popularGenres.length > 0
      ? overlay.popularGenres
      : defaultPopular
  );
  const popular = new Set(base);
  for (const name of selected) {
    if (!byName.has(name)) {
      skipped += 1;
      continue;
    }
    const before = popular.size;
    if (action.popular) popular.add(name);
    else popular.delete(name);
    if (popular.size !== before) changed += 1;
  }
  next.popularGenres = Array.from(popular);
  return { overlay: next, changed, skipped };
}

/** Выбор/снятие выбора всех строк списка (для кнопки «Выбрать все»). */
export function toggleAll(selected: Set<string>, all: string[], value: boolean): Set<string> {
  const next = new Set(selected);
  for (const id of all) {
    if (value) next.add(id);
    else next.delete(id);
  }
  return next;
}
