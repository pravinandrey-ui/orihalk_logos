/**
 * Единственное правило «пропустить ревизию» непрерывного прогона.
 *
 * Раньше ревизия пропускалась **сама**: хватало средней оценки Критика ≥ 8.
 * Второй способ сэкономить токены за спиной автора — ровно то, что правило
 * проекта запрещает, поэтому теперь пропуск возможен только по галочке
 * «Пропускать ревизию, если замечаний нет» в диалоге генерации.
 *
 * Условие пропуска тройное:
 *  1. автор включил галочку на этот прогон;
 *  2. в паспорте правок нет замечаний, которые требуют работы (слабые места,
 *     советы, противоречия канону, метки стиля). Мягкие тезисы беты («учесть
 *     мягко») правкой не считаются — иначе пропуск не сработал бы никогда;
 *  3. средняя оценка Критика ≥ порога. Оценки нет (`NaN`) — ревизия выполняется:
 *     отсутствие данных не повод пропустить правку.
 */

import type { CritiqueResult } from '../types/agent';
import type { RevisionBrief } from '../types/revision';
import { averageCritiqueScore, REVISION_SKIP_AVG_SCORE } from '../utils/quality';

interface RevisionSkipInput {
  /** «Паспорт правок» — то, что уйдёт ревизору. */
  brief: RevisionBrief;
  /** Оценка Критика из уже отработавшего этапа. `null` — оценки нет. */
  critique: CritiqueResult | null;
  /** Галочка автора на этот прогон (по умолчанию выключена). */
  enabled: boolean;
  /**
   * У автора есть актуальные замечания к тексту главы. Они приходят ревизору
   * блоком `[ЗАМЕЧАНИЯ АВТОРА К ЭТОЙ ГЛАВЕ]`, а не паспортом, поэтому паспорт о
   * них не знает — без этого флага пустой паспорт пропустил бы правку по
   * замечаниям.
   */
  hasAuthorNotes?: boolean;
}

/** Есть ли замечания, требующие работы ревизора: паспорт или метки автора. */
export function hasActionableNotes(brief: RevisionBrief, hasAuthorNotes = false): boolean {
  return (
    hasAuthorNotes ||
    brief.weaknesses.length > 0 ||
    brief.suggestions.length > 0 ||
    brief.continuityIssues.length > 0 ||
    (brief.styleNotes ?? []).length > 0
  );
}

/** Пропускать ли ревизию при текущем паспорте, оценке и решении автора. */
export function shouldSkipRevision({
  brief,
  critique,
  enabled,
  hasAuthorNotes,
}: RevisionSkipInput): boolean {
  if (!enabled) return false;
  if (hasActionableNotes(brief, hasAuthorNotes)) return false;
  if (!critique) return false;
  const average = averageCritiqueScore(critique);
  return Number.isFinite(average) && average >= REVISION_SKIP_AVG_SCORE;
}

/** Строка монитора прогона: почему ревизия пропущена. */
export function describeRevisionSkip({
  critique,
}: Omit<RevisionSkipInput, 'enabled'>): string {
  const average = critique ? averageCritiqueScore(critique) : NaN;
  const score = Number.isFinite(average) ? average.toFixed(1) : '—';
  // Пропуск бывает только при пустом паспорте правок: «замечаний нет» — факт,
  // а не украшение строки.
  return `Ревизия пропущена: замечаний нет, оценка ${score}`;
}
