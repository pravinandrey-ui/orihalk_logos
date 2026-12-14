import React, { useRef, useState } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { cn } from '@/lib/utils';
import { STORY_CHAPTER_COUNT_MAX } from '../../utils/chapterVolume';

/** Потолок ориентира для книги: тот же, что у мастера и «Стиля и объёма». */
const BOOK_CHAPTER_COUNT_MAX = 100;

/**
 * Бейдж числа глав у корня дерева: «N из M» — факт против цели книги.
 *
 * Ориентир `targetChapterCount` раньше правился только в
 * «… → Стиль и объём → Целевое количество глав», то есть найти его было
 * невозможно: книга с целью 3 и 21 фактической главой выглядела нормой. Здесь
 * расхождение видно сразу, а клик по бейджу превращает его в инлайн-инпут.
 *
 * Запись идёт **единственным** путём — `updateGenerationConfig`: своего
 * стор-метода у пилюли нет, поэтому подменю и это поле не могут разойтись.
 *
 * Если факт больше цели — тон `warning` и подсказка: это же число читают блок
 * `[ЦЕЛЕВЫЕ ОРИЕНТАРЫ]` и `utils/finaleControl.ts`, то есть промах цели
 * уводит и объём главы, и расстояние до финала.
 */
export const BookTargetChapters: React.FC<{
  /** Фактическое число глав (глав основной линии в дереве). */
  count: number;
  className?: string;
}> = ({ count, className }) => {
  const currentBook = useBookStore(state => state.currentBook);
  const updateGenerationConfig = useBookStore(state => state.updateGenerationConfig);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  // `Esc` снимает инпут, а снятие инпута даёт `blur` — без флага отмена
  // записывала бы набранное число.
  const cancelledRef = useRef(false);

  const max = currentBook?.kind === 'story' ? STORY_CHAPTER_COUNT_MAX : BOOK_CHAPTER_COUNT_MAX;
  // Ориентир не задан — цель равна факту: расхождения нет, и предупреждать не о чем.
  const target = currentBook?.generationConfig?.targetChapterCount ?? count;
  const overshoot = count > target;

  const startEditing = (event: React.MouseEvent) => {
    // Строка дерева кликабельна: без этого бейдж схлопывал бы дерево.
    event.stopPropagation();
    setDraft(String(target));
    setEditing(true);
  };

  const commit = () => {
    setEditing(false);
    if (cancelledRef.current) {
      cancelledRef.current = false;
      return;
    }
    const parsed = parseInt(draft, 10);
    const book = useBookStore.getState().currentBook;
    if (!book || !Number.isFinite(parsed)) return;
    const clamped = Math.max(1, Math.min(max, parsed));
    if (clamped === book.generationConfig?.targetChapterCount) return;
    updateGenerationConfig({
      ...(book.generationConfig ?? {
        steps: ['plan', 'text', 'critique', 'revision', 'world'],
        targetChapterCount: clamped,
        pauseBetweenChapters: true,
      }),
      targetChapterCount: clamped,
    });
  };

  if (editing) {
    return (
      <input
        type="number"
        min={1}
        max={max}
        autoFocus
        value={draft}
        aria-label="Целевое количество глав"
        data-testid="book-target-chapters-input"
        onClick={event => event.stopPropagation()}
        onChange={event => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={event => {
          event.stopPropagation();
          if (event.key === 'Enter') {
            event.preventDefault();
            commit();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            cancelledRef.current = true;
            setEditing(false);
          }
        }}
        className="h-6 w-14 shrink-0 rounded-full border border-primary/30 bg-white px-1.5 text-center text-2xs font-semibold tabular-nums text-zinc-800 outline-none dark:border-primary/40 dark:bg-zinc-900 dark:text-zinc-100"
      />
    );
  }

  return (
    <button
      type="button"
      onClick={startEditing}
      data-testid="book-target-chapters"
      aria-label={`Глав ${count} из ${target}. Изменить целевое количество глав`}
      title={
        overshoot
          ? 'Цель книги меньше числа глав: обновите ориентир или финал'
          : 'Факт и цель книги. Клик — изменить цель'
      }
      className={cn(
        'shrink-0 rounded-full px-2 py-0.5 text-2xs font-medium tabular-nums transition-colors',
        overshoot
          ? 'bg-warning/10 text-warning hover:bg-warning/20 dark:bg-warning/15 dark:text-warning'
          : 'bg-zinc-100 text-muted-foreground hover:bg-zinc-200/70 dark:bg-zinc-800 dark:text-muted-foreground',
        className
      )}
    >
      {count} из {target}
    </button>
  );
};
