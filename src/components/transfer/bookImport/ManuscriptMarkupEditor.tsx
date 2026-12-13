/**
 * Текстовый режим разметки: полный текст рукописи и границы глав прямо в нём.
 *
 * Почему не «Слить/Разделить» в списке: без текста эти действия — угадывание.
 * Здесь автор видит абзац, ставит на нём границу главы (`+` в жёлобе), правит
 * название на месте и убирает случaйную границу. Всё это — операции над марками
 * (`stores/useBookImportStore`), поэтому список глав показывает то же самое.
 *
 * Файл — координатор: строки, тулбар и прокрутка живут в отдельных файлах
 * (`MarkupMarkRow`, `MarkupParagraphRow`, `MarkupToolbar`, `useMarkupScroll`),
 * иначе компонент перерастает бюджет.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { VirtualList } from '@/components/ui/virtual-list';
import { cn } from '@/lib/utils';
import type { ChapterMark, MarkupParagraph, ParsedChapter } from '../../../utils/manuscriptImport/types';
import {
  findParagraphMatches,
  paragraphMatches,
  paragraphSegments,
  stepMatch,
} from '../../../utils/manuscriptImport/search';
import { MarkupMarkRow } from './MarkupMarkRow';
import { MarkupParagraphRow } from './MarkupParagraphRow';
import { MarkupToolbar } from './MarkupToolbar';
import { useMarkupScroll, type MarkupRow } from './useMarkupScroll';

interface ManuscriptMarkupEditorProps {
  paragraphs: MarkupParagraph[];
  marks: ChapterMark[];
  /** Главы — производное от марок: из них берётся объём в словах. */
  chapters: ParsedChapter[];
  /** Позиция чтения: переживает переключение вида и возврат с шага «Анализ». */
  positionRef: { top: number };
  onStartChapter: (paragraph: number) => void;
  onRemoveMark: (index: number) => void;
  onRenameMark: (index: number, title: string) => void;
  onToggleHeading: (paragraph: number) => void;
  onSetBookStart: (paragraph: number) => void;
}

export const ManuscriptMarkupEditor: React.FC<ManuscriptMarkupEditorProps> = ({
  paragraphs,
  marks,
  chapters,
  positionRef,
  onStartChapter,
  onRemoveMark,
  onRenameMark,
  onToggleHeading,
  onSetBookStart,
}) => {
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const [activeMatch, setActiveMatch] = useState(0);

  const matches = useMemo(() => findParagraphMatches(paragraphs, query), [paragraphs, query]);
  const currentMatch = matches[activeMatch] ?? null;
  const { rows, scrollTo, jumpValue, jumpToChapter, scrollToParagraph, initialScrollTop } =
    useMarkupScroll({ paragraphs, marks, chapters, positionRef });

  useEffect(() => {
    // Новый запрос — начинаем с первого совпадения, а не с прежнего номера.
    setActiveMatch(0);
  }, [query]);

  // Прыжок к активному совпадению: абзац → строка виртуального списка.
  useEffect(() => {
    if (!currentMatch) return;
    scrollToParagraph(currentMatch.paragraph);
  }, [currentMatch, scrollToParagraph]);

  const step = useCallback(
    (direction: 1 | -1) => {
      const next = stepMatch(matches, activeMatch, direction);
      if (next >= 0) setActiveMatch(next);
    },
    [matches, activeMatch]
  );

  const commitTitle = useCallback(
    (chapter: number) => {
      onRenameMark(chapter, draft);
      setEditing(null);
    },
    [draft, onRenameMark]
  );

  const startEditing = useCallback((chapter: number) => {
    setEditing(chapter);
    setDraft(chapters[chapter]?.title ?? '');
  }, [chapters]);

  const renderRow = (row: MarkupRow) => {
    if (row.kind === 'mark') {
      const label = chapters[row.chapter]?.title || `Глава ${row.chapter + 1}`;
      return (
        <MarkupMarkRow
          chapter={row.chapter}
          mark={row.mark}
          label={label}
          words={row.words}
          editing={editing === row.chapter && !paragraphs[row.mark.paragraph]?.heading}
          draft={draft}
          onDraft={setDraft}
          onStartEditing={() => startEditing(row.chapter)}
          onCommit={() => commitTitle(row.chapter)}
          onCancel={() => setEditing(null)}
          onRemove={() => onRemoveMark(row.chapter)}
          onToggleBookStart={() => onSetBookStart(row.mark.paragraph)}
        />
      );
    }

    const isBoundary = marks.some(mark => mark.paragraph === row.paragraph);
    const markOfRow = marks.findIndex(mark => mark.paragraph === row.paragraph);
    const segments = query
      ? paragraphSegments(row.text, paragraphMatches(matches, row.paragraph), activeMatch).map(
          (segment, index) =>
            segment.match ? (
              <mark
                key={index}
                data-testid="book-import-search-hit"
                className={cn(
                  'rounded px-0.5 text-zinc-900 dark:text-zinc-100',
                  segment.matchIndex === currentMatch?.index
                    ? 'bg-primary/30'
                    : 'bg-amber-200/60 dark:bg-amber-400/25'
                )}
              >
                {segment.text}
              </mark>
            ) : (
              <span key={index}>{segment.text}</span>
            )
        )
      : null;

    const isBookStart = marks[0]?.paragraph === row.paragraph && !!marks[0]?.head;

    return (
      <MarkupParagraphRow
        paragraph={row.paragraph}
        text={row.text}
        heading={row.heading}
        underMark={isBoundary}
        bookStart={isBookStart}
        segments={segments}
        // Заголовок правится там, где он стоит: это то же название марки.
        editing={row.heading && markOfRow >= 0 && editing === markOfRow}
        draft={draft}
        onDraft={setDraft}
        onCommit={() => markOfRow >= 0 && commitTitle(markOfRow)}
        onCancel={() => setEditing(null)}
        onStartEditing={() => markOfRow >= 0 && startEditing(markOfRow)}
        onStartChapter={() => onStartChapter(row.paragraph)}
        onToggleHeading={() => onToggleHeading(row.paragraph)}
        onToggleBookStart={() => onSetBookStart(row.paragraph)}
        hasMark={isBoundary}
      />
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-2" data-testid="book-import-markup">
      <MarkupToolbar
        chaptersCount={marks.length}
        paragraphsCount={paragraphs.length}
        query={query}
        onQuery={setQuery}
        matches={matches.length}
        activeMatch={activeMatch}
        onPrev={() => step(-1)}
        onNext={() => step(1)}
        jumpValue={jumpValue}
        chapters={chapters}
        onJump={jumpToChapter}
      />

      <div className="min-h-0 flex-1 rounded-2xl border border-zinc-200 bg-white/70 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/40">
        <VirtualList
          fill
          items={rows}
          // Ключ врезки — по абзацу, а не по номеру главы: при удалении соседней
          // главы номера съезжают, и замер высоты относился бы к другой строке.
          getKey={(row: MarkupRow) => (row.kind === 'mark' ? `m${row.mark.paragraph}` : `p${row.paragraph}`)}
          scrollTo={scrollTo}
          initialScrollTop={initialScrollTop}
          resetScrollOnChange={false}
          onScroll={top => {
            positionRef.top = top;
          }}
          renderItem={renderRow}
          rowClassName="py-1"
          className="px-1"
          testId="book-import-markup-list"
        />
      </div>
    </div>
  );
};
