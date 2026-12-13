/**
 * Прокрутка и «строки» текстового режима разметки.
 *
 * Почему отдельным хуком: у редактора две разные задачи — содержимое строк
 * (абзац, врезка границы) и навигация по ним (поиск, прыжок к главе, сохранение
 * места чтения). Вторая задача не знает ни про JSX, ни про стили, поэтому живёт
 * здесь: `ManuscriptMarkupEditor` остаётся координатором в рамках бюджета файла.
 *
 * Строки строятся по абзацам, а не по главам: автору нужно видеть, где именно
 * стоит граница, а заголовок — строкой в потоке, а не только во врезке.
 */
import { useCallback, useMemo, useState } from 'react';
import type { VirtualScrollRequest } from '@/components/ui/virtual-list';
import type { ChapterMark, MarkupParagraph, ParsedChapter } from '../../../utils/manuscriptImport/types';
import { countWords } from '../../../utils/words';

export type MarkupRow =
  | { kind: 'mark'; chapter: number; mark: ChapterMark; words: number }
  | { kind: 'paragraph'; paragraph: number; text: string; heading: boolean };

interface MarkupScrollInput {
  paragraphs: MarkupParagraph[];
  marks: ChapterMark[];
  chapters: ParsedChapter[];
  /** Позиция чтения, переживающая переключение вида и шага (живёт в черновике). */
  positionRef: { top: number };
}

interface MarkupScrollApi {
  rows: MarkupRow[];
  /** Запрос прыжка к строке: `tick` растит счётчик, чтобы повторный выбор сработал. */
  scrollTo: VirtualScrollRequest | undefined;
  /** Выбранная в селекте глава (0 — «не выбрано»). */
  jump: number;
  /** Значение для селекта: после удаления глав выбор не «проваливается». */
  jumpValue: number;
  jumpToChapter: (value: string) => void;
  scrollToParagraph: (paragraph: number) => void;
  initialScrollTop: number;
}

export function useMarkupScroll(input: MarkupScrollInput): MarkupScrollApi {
  const { paragraphs, marks, chapters, positionRef } = input;
  const [jump, setJump] = useState(0);
  const [scrollTo, setScrollTo] = useState<VirtualScrollRequest | undefined>(undefined);

  const rows = useMemo(() => {
    const result: MarkupRow[] = [];
    const starts = new Map<number, number>();
    marks.forEach((mark, index) => {
      if (!starts.has(mark.paragraph)) starts.set(mark.paragraph, index);
    });
    paragraphs.forEach((paragraph, index) => {
      const chapter = starts.get(index);
      if (chapter !== undefined) {
        result.push({
          kind: 'mark',
          chapter,
          mark: marks[chapter],
          words: countWords(chapters[chapter]?.text ?? ''),
        });
      }
      // Строка-заголовок остаётся в потоке: автор видит её там, где она стоит,
      // а не только обрезанной подписью во врезке границы.
      result.push({
        kind: 'paragraph',
        paragraph: index,
        text: paragraph.text,
        heading: paragraph.heading,
      });
    });
    return result;
  }, [paragraphs, marks, chapters]);

  const jumpToChapter = useCallback(
    (value: string) => {
      const chapter = Number(value);
      setJump(chapter);
      if (chapter <= 0) return;
      const at = rows.findIndex(row => row.kind === 'mark' && row.chapter === chapter - 1);
      if (at >= 0) setScrollTo(previous => ({ row: at, tick: (previous?.tick ?? 0) + 1 }));
    },
    [rows]
  );

  const scrollToParagraph = useCallback(
    (paragraph: number) => {
      const at = rows.findIndex(row => row.kind === 'paragraph' && row.paragraph === paragraph);
      if (at < 0) return;
      setScrollTo(previous => ({ row: at, tick: (previous?.tick ?? 0) + 1 }));
    },
    [rows]
  );

  return {
    rows,
    scrollTo,
    jump,
    jumpValue: jump > chapters.length ? 0 : jump,
    jumpToChapter,
    scrollToParagraph,
    initialScrollTop: positionRef.top,
  };
}
