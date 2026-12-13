/**
 * «План финала добавил главы»: подсчёт, лимит и текст вопроса.
 *
 * Финализатор вправе предложить новые главы: линии, которые нечем закрыть в
 * оставшихся. Раньше это означало конец прогона — автор дописывал такие главы
 * вручную. Теперь прогон может продолжить их сам, но только по решению автора и
 * только в пределах лимита: «добавили 8 глав» не должно тихо превращаться в
 * новый прогон на двадцать вызовов.
 */
import type { Book } from '../types/book';

/** Потолок глав на прогон: продолжение после плана ограничено сверху. */
export const MAX_RUN_CHAPTERS = 20;

/** Сколько глав план добавил сверх уже существовавших глав книги. */
export function planAddedChapters(book: Book, knownChapters: number): number {
  const plan = book.finaleConfig?.lastPlan;
  if (!plan) return 0;
  const fromPlan = plan.chapters.filter(chapter => chapter.number > knownChapters).length;
  if (fromPlan > 0) return fromPlan;
  // Фолбэк: план правил число глав, но новые номера не назвал.
  const delta = typeof plan.chapterCountDelta === 'number' ? Math.round(plan.chapterCountDelta) : 0;
  return Math.max(0, delta);
}

/**
 * Сколько глав реально удастся дописать в этом прогоне: лимит сверху и «сколько
 * план добавил». `0` — прогон остановится (лимит или плана не было).
 */
export function capContinueChapters(added: number, chaptersDone: number): number {
  if (!Number.isFinite(added) || added <= 0) return 0;
  return Math.max(0, Math.min(Math.round(added), MAX_RUN_CHAPTERS - chaptersDone));
}

/**
 * Фраза для паузы финализации: что именно план добавил и какие линии эти главы
 * закроют. Пустая строка — добавлять нечего, вопрос не задаётся.
 */
export function describePlanAddedChapters(
  book: Book,
  knownChapters: number
): string {
  const plan = book.finaleConfig?.lastPlan;
  if (!plan) return '';
  const added = plan.chapters
    .filter(chapter => chapter.number > knownChapters)
    .sort((a, b) => a.number - b.number);
  if (added.length === 0) return '';

  const numbers =
    added.length === 1
      ? `главу ${added[0].number}`
      : `главы ${added.slice(0, -1).map(ch => ch.number).join(', ')} и ${added[added.length - 1].number}`;
  const lines = added
    .flatMap(chapter => chapter.closes || [])
    .map(name => `«${name}»`)
    .filter(Boolean);

  return lines.length > 0
    ? `План добавил ${numbers} (закрывают линии ${lines.join(' и ')}).`
    : `План добавил ${numbers}.`;
}
