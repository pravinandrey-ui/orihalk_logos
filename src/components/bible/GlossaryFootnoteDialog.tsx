import React, { useMemo } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { Button } from '../ui/button';
import { ModalShell } from '../ui/modal-shell';
import { Quote } from 'lucide-react';
import { applyTermFootnote, describeTermUse, findFirstTermUse } from '../../utils/glossaryApply';
import { nextFootnoteNumber } from '../../utils/footnotes';
import type { BookTerm } from '../../types/glossary';

/**
 * Подтверждение расшифровки термина сноской.
 *
 * Молча текст главы не правится: сначала автор видит **место** («глава 3 «Имя»,
 * абзац 2») и два предпросмотра — где встанет метка и что уйдёт в сноску. Только
 * после «Вставить сноску» в главу пишутся метка `[^N]` и строка определения
 * (`utils/footnotes.attachFootnoteAt`), а термин получает отметку
 * `explainedChapter` — она же блокирует повторную расшифровку.
 *
 * Запись идёт двумя действиями стора: `updateChapterContent` (текст) и
 * `markTermExplained` (отметка в словаре). Нового пути записи нет.
 */
export const GlossaryFootnoteDialog: React.FC<{
  term: BookTerm;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}> = ({ term, open, onOpenChange }) => {
  const currentBook = useBookStore(state => state.currentBook);
  const updateChapterContent = useBookStore(state => state.updateChapterContent);
  const markTermExplained = useBookStore(state => state.markTermExplained);

  const use = useMemo(
    () => (currentBook ? findFirstTermUse(currentBook, term.term) : null),
    [currentBook, term.term]
  );

  /**
   * Строка контекста с меткой на месте — то, что автор увидит в главе.
   *
   * Номер считается той же функцией, что и при вставке: предпросмотр `[^N]`
   * показывал заполнитель вместо номера и расходился с реальной сноской.
   */
  const preview = useMemo(() => {
    if (!currentBook || !use) return null;
    const chapter = currentBook.chapters.find(item => item.id === use.chapterId);
    const text = chapter?.content ?? '';
    const from = Math.max(0, text.lastIndexOf('\n', use.index) + 1);
    const rawEnd = text.indexOf('\n', use.index);
    const to = rawEnd < 0 ? text.length : rawEnd;
    const marker = `[^${nextFootnoteNumber(text)}]`;
    const line =
      text.slice(from, use.index + term.term.trim().length) +
      marker +
      text.slice(use.index + term.term.trim().length, to);
    return line.trim();
  }, [currentBook, use, term.term]);

  const handleInsert = () => {
    if (!currentBook || !use) return;
    const chapter = currentBook.chapters.find(item => item.id === use.chapterId);
    if (!chapter) return;
    const applied = applyTermFootnote(chapter.content, use, term.term, term.definition);
    updateChapterContent(use.chapterId, applied.value);
    markTermExplained(term.id, use.chapterNumber);
    onOpenChange(false);
  };

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      icon={<Quote />}
      title={`Расшифровать «${term.term}» сноской`}
      description={
        use
          ? describeTermUse(use)
          : 'Термин не встречается в тексте глав — вставлять сноску некуда.'
      }
      testId="glossary-footnote-dialog"
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} className="rounded-xl">
            Отмена
          </Button>
          <Button
            onClick={handleInsert}
            disabled={!use}
            data-testid="glossary-footnote-insert"
            className="rounded-xl bg-primary text-primary-foreground hover:bg-primary/90"
          >
            Вставить сноску
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1">
          <span className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
            Метка в тексте
          </span>
          <p className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 font-serif text-sm leading-relaxed text-zinc-800 dark:border-zinc-800 dark:bg-zinc-800/40 dark:text-zinc-200">
            {preview ?? '—'}
          </p>
        </div>

        <div className="space-y-1">
          <span className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
            Текст сноски в конце главы
          </span>
          <p className="rounded-xl border border-primary/25 bg-primary/5 p-3 text-sm leading-relaxed text-zinc-800 dark:border-primary/30 dark:text-zinc-200">
            {term.definition}
          </p>
        </div>

        <p className="text-2xs leading-relaxed text-muted-foreground">
          Текст главы не переписывается: метка встаёт вплотную к первому употреблению, а
          расшифровка — отдельной строкой в конце главы. Отменить вставку можно в «Истории версий».
        </p>
      </div>
    </ModalShell>
  );
};
