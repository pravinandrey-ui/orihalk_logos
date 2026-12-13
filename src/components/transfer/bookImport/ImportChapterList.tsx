/**
 * Список глав на шаге «Главы»: быстрый обзор и грубые правки.
 *
 * Действия идут в стор операциями над марками разметки (`mergeChapterAt`,
 * `splitChapterAt`) — список ничего не пересчитывает у себя, поэтому правка
 * здесь сразу видна в текстовом режиме разметки и наоборот. Разметка и
 * `data-testid` прежние: это второй вид той же модели, а не отдельный редактор.
 *
 * Действия — постоянные иконки в строке, а не меню на наведении: на
 * тач-устройстве `group-hover` не существует, и разметка была недоступна.
 */
import React, { useCallback, useMemo, useState } from 'react';
import { ArrowDownToLine, Scissors, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { ParsedChapter } from '../../../utils/manuscriptImport/types';
import { countWords } from '../../../utils/words';

interface ImportChapterListProps {
  chapters: ParsedChapter[];
  onMerge: (index: number) => void;
  onSplit: (index: number) => void;
  onRename: (index: number, title: string) => void;
}

/**
 * Номер главы печатается один раз: если название уже начинается с «Глава N», то
 * «3. Глава 3. Пепел» читается как ошибка нумерации, а не как список.
 */
function showsOrderNumber(index: number, title: string): boolean {
  return !new RegExp(`^(?:глава|chapter)\\s*${index + 1}(?!\\d)`, 'i').test(title.trim());
}

export const ImportChapterList: React.FC<ImportChapterListProps> = ({
  chapters,
  onMerge,
  onSplit,
  onRename,
}) => {
  const [editing, setEditing] = useState<number | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [filter, setFilter] = useState('');

  const commitTitle = useCallback(
    (index: number) => {
      onRename(index, draftTitle);
      setEditing(null);
    },
    [draftTitle, onRename]
  );

  /**
   * Фильтр по названию главы — тот же поиск, что в текстовом режиме, но по
   * заголовкам: в длинной рукописи «Глава 47» ищут именно так. Индекс главы
   * остаётся исходным: действия и переименование адресуют главу, а не строку
   * списка.
   */
  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    const rows = chapters.map((chapter, index) => ({ chapter, index }));
    if (!needle) return rows;
    return rows.filter(({ chapter }) => chapter.title.toLowerCase().includes(needle));
  }, [chapters, filter]);

  return (
    <div className="space-y-2">
      {chapters.length > 6 && (
        <div className="relative" data-testid="book-import-chapter-filter">
          <Search
            className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="search"
            value={filter}
            aria-label="Найти главу по названию"
            placeholder="Найти главу по названию"
            data-testid="book-import-chapter-filter-input"
            onChange={event => setFilter(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Escape') setFilter('');
            }}
            className="h-7 w-full rounded-lg border border-zinc-200 bg-white pl-7 pr-16 text-2xs text-zinc-800 outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-primary/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
          <span className="pointer-events-none absolute right-7 top-1/2 -translate-y-1/2 font-mono text-2xs tabular-nums text-muted-foreground">
            {filter.trim() ? `${visible.length} из ${chapters.length}` : ''}
          </span>
          {filter && (
            <button
              type="button"
              aria-label="Очистить поиск глав"
              onClick={() => setFilter('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      )}

      {visible.length === 0 ? (
        <p className="rounded-xl bg-muted/50 px-3 py-2 text-2xs text-muted-foreground">
          Глав с таким названием нет. Измените запрос или очистите поиск.
        </p>
      ) : null}

      <ul className="space-y-1.5" data-testid="book-import-chapters">
        {visible.map(({ chapter, index }) => {
          const paragraphs = chapter.text.split(/\n{2,}/).filter(part => part.trim().length > 0);
          const numbered = showsOrderNumber(index, chapter.title);
          return (
            <li
              key={`${index}-${chapter.title}`}
              data-testid="book-import-chapter"
              className="rounded-xl border border-zinc-200 bg-white/70 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/40"
            >
              <div className="flex items-center gap-2">
                {numbered && (
                  <span className="w-7 shrink-0 font-mono text-2xs text-muted-foreground">
                    {index + 1}
                  </span>
                )}
                {editing === index ? (
                  <Input
                    autoFocus
                    value={draftTitle}
                    data-testid="book-import-chapter-title-input"
                    onChange={event => setDraftTitle(event.target.value)}
                    onBlur={() => commitTitle(index)}
                    onKeyDown={event => {
                      if (event.key === 'Enter') commitTitle(index);
                      if (event.key === 'Escape') setEditing(null);
                    }}
                    className="h-7 flex-1 rounded-lg text-xs"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(index);
                      setDraftTitle(chapter.title);
                    }}
                    className="min-w-0 flex-1 truncate text-left text-xs font-medium text-zinc-800 hover:text-primary dark:text-zinc-100"
                    title="Переименовать главу"
                  >
                    {chapter.title}
                  </button>
                )}
                <span className="shrink-0 font-mono text-2xs text-muted-foreground">
                  {countWords(chapter.text).toLocaleString('ru-RU')} сл.
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={index + 1 >= chapters.length}
                  onClick={() => onMerge(index)}
                  aria-label={`Слить главу ${index + 1} со следующей`}
                  title="Слить со следующей"
                  className="h-6 w-6 shrink-0 rounded-lg p-0 text-muted-foreground disabled:opacity-30"
                >
                  <ArrowDownToLine className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={paragraphs.length < 2}
                  onClick={() => onSplit(index)}
                  aria-label={`Разделить главу ${index + 1}`}
                  title="Разделить"
                  className="h-6 w-6 shrink-0 rounded-lg p-0 text-muted-foreground disabled:opacity-30"
                >
                  <Scissors className="h-3.5 w-3.5" />
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
