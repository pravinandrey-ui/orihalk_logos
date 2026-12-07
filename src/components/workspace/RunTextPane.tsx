import React from 'react';
import { BookOpen, PenLine } from 'lucide-react';
import { Button } from '../ui/button';
import { RICH_TEXT_CLASS } from './rich/richTextUtils';
import { cn } from '@/lib/utils';
import { useRunStore } from '../../stores/useRunStore';
import { useApiStatsStore } from '../../stores/useApiStatsStore';
import { segmentText } from '../../utils/revisionDiff';
import { symbolsLabel } from '../../utils/pluralize';
import type { Book } from '../../types/book';

/**
 * Текст главы прогона — только для чтения.
 *
 * Три состояния, которые раньше смешивались:
 * 1. **Поток.** Пока модель пишет, здесь видно, как приходит текст (курсор,
 *    счётчик символов, «идёт запись»), а не пустоту до применения этапа. Поток
 *    уже коалесцируется по кадру (`utils/streamCoalescer.ts`), поэтому отдельный
 *    `requestAnimationFrame` не нужен — рендер и так не чаще кадра.
 * 2. **Итог.** После этапа — текст из книги; пока он не появился, поток служит
 *    черновиком.
 * 3. **Правки.** Если ревизия оставила диапазоны (`utils/revisionDiff.ts`) и
 *    книга содержит ровно тот текст, по которому они считались, изменённые
 *    фрагменты подсвечиваются. Редактор не трогаем: курсор и undo молчат.
 */
export const RunTextPane: React.FC<{
  book: Book | null;
  chapterNumber: number | null;
  onOpenInEditor: (chapterNumber: number) => void;
}> = ({ book, chapterNumber, onOpenInEditor }) => {
  const isRunning = useRunStore(state => state.isRunning);
  const lastPatches = useRunStore(state => state.lastPatches);
  const streamBuffer = useApiStatsStore(state => state.streamBuffer);
  const streaming = useApiStatsStore(state => state.activeRequest);

  const chapter =
    chapterNumber === null
      ? null
      : book?.chapters.find(row => row.number === chapterNumber) ?? null;

  // Поток показываем только в фазе получения: в «ожидании» и «разборе» он был бы
  // вчерашним текстом.
  const live = isRunning && streaming?.phase === 'receiving' ? streamBuffer.trim() : '';
  const content = chapter?.content ?? '';
  // Подсветка — только если текст книги совпадает с тем, на котором считались
  // диапазоны: иначе индексы указывали бы в другое место.
  const highlight =
    lastPatches &&
    lastPatches.ranges.length > 0 &&
    chapterNumber !== null &&
    lastPatches.chapterNumber === chapterNumber &&
    lastPatches.text === content
      ? lastPatches.ranges
      : [];

  const segments = highlight.length > 0 ? segmentText(content, highlight) : null;

  return (
    <div data-testid="run-text-pane" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 truncate text-2xs font-semibold text-zinc-700 dark:text-zinc-200">
          {chapter?.title?.trim() || (chapterNumber ? `Глава ${chapterNumber}` : 'Текст главы')}
        </span>
        {chapter && (
          <Button
            variant="outline"
            size="sm"
            className="h-7 shrink-0 gap-1.5 rounded-lg text-2xs"
            onClick={() => onOpenInEditor(chapter.number)}
          >
            <BookOpen className="h-3.5 w-3.5 text-primary" />
            Открыть в редакторе
          </Button>
        )}
      </div>

      {live && (
        <div data-testid="run-text-live" className="space-y-1">
          {/* Один пульс на экран: пульсирует каретка в тексте, а не иконка.
              Две пульсации рядом читаются как два разных процесса. */}
          <p className="flex items-center gap-1.5 text-2xs font-semibold text-primary">
            <PenLine className="h-3 w-3" aria-hidden />
            идёт запись · {symbolsLabel(live.length)}
          </p>
          <div
            className={cn(
              RICH_TEXT_CLASS,
              // Нейтральная поверхность плюс акцентная полоса слева: `primary`
              // остаётся у статуса «идёт запись», а не у фона текста.
              'max-h-[38vh] overflow-y-auto rounded-2xl border-l-4 border-l-primary bg-zinc-50 px-4 py-3 text-zinc-800 scrollbar-soft dark:bg-zinc-800/40 dark:text-zinc-200'
            )}
          >
            {live}
            <span aria-hidden className="ml-0.5 inline-block h-4 w-0.5 animate-pulse bg-primary align-middle" />
          </div>
        </div>
      )}

      {!content.trim() && !live ? (
        <p data-testid="run-text-empty" className="text-xs text-muted-foreground">
          {chapterNumber === null
            ? 'Текст появится, когда прогон начнёт главу.'
            : `У главы ${chapterNumber} пока нет текста — он появится после этапа «Текст».`}
        </p>
      ) : (
        content.trim() && (
          <div
            className={cn(
              RICH_TEXT_CLASS,
              'max-h-[45vh] overflow-y-auto rounded-2xl border border-zinc-200/80 bg-white px-4 py-3 text-zinc-800 scrollbar-soft dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200'
            )}
          >
            {segments
              ? segments.map((segment, index) =>
                  segment.changed ? (
                    // Подсветка правки: чтение, а не правка — редактор не трогаем.
                    <mark
                      key={index}
                      data-testid="run-text-changed"
                      className="rounded bg-warning/25 text-inherit dark:bg-warning/30"
                    >
                      {segment.text}
                    </mark>
                  ) : (
                    <React.Fragment key={index}>{segment.text}</React.Fragment>
                  )
                )
              : content}
          </div>
        )
      )}
    </div>
  );
};
