/**
 * Шаг «Готово»: книга записана, показываем провенанс и два следующих шага.
 *
 * Провенанс здесь не украшение: если пачку пропустили или глав было меньше, чем
 * в файле, это видно сразу — до того, как пользователь начнёт работать с книгой.
 */
import React from 'react';
import { BookOpen, CheckCircle2, FileText } from 'lucide-react';
import { BRANCH } from '../../../../components/icons/semantics';
import { Button } from '@/components/ui/button';
import { emitAppCommand } from '../../../../utils/commandBus';
import type { ImportedBookResult, ImportSource } from '../../../../types/bookImport';
import { importSourceLabel, styleSourceLabel } from '../../../../utils/bookImport/payload';

interface DoneStepProps {
  result: ImportedBookResult;
  source: ImportSource | null;
  onOpenBook: () => void;
  onRestart: () => void;
}

export const DoneStep: React.FC<DoneStepProps> = ({ result, source, onOpenBook, onRestart }) => (
  <div className="space-y-4" data-testid="book-import-done">
    <div className="flex items-start gap-2.5 rounded-2xl border border-success/30 bg-success/5 px-3 py-2.5">
      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
      <div className="min-w-0 space-y-1">
        <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-100">Книга создана</p>
        <p className="text-2xs text-zinc-600 dark:text-zinc-300">{result.summary}</p>
      </div>
    </div>

    {source && (
      <div className="space-y-0.5 text-2xs text-muted-foreground">
        <p className="flex items-center gap-1.5">
          <FileText className="h-3.5 w-3.5" aria-hidden="true" />
          {importSourceLabel(source)}
          {source.chaptersAnalyzed > 0
            ? ` · глав в анализе: ${source.chaptersAnalyzed}`
            : ' · без анализа глав'}
        </p>
        {/* Провенанс стиля: автор видит, что манера пришла из текста, а не из модели. */}
        <p data-testid="book-import-done-style">{`Стиль: ${styleSourceLabel(source)}`}</p>
        {typeof source.issuesCount === 'number' && source.issuesCount > 0 && (
          <p data-testid="book-import-done-issues">
            {`Замечаний аналитика: ${source.issuesCount} — текст не переписывался, правки применяете вы.`}
          </p>
        )}
      </div>
    )}

    <div className="flex flex-wrap gap-2">
      <Button
        type="button"
        onClick={onOpenBook}
        data-testid="book-import-done-open"
        className="gap-1.5 rounded-xl text-xs"
      >
        <BookOpen className="h-3.5 w-3.5" /> Открыть книгу
      </Button>
      <Button
        type="button"
        variant="outline"
        onClick={() => emitAppCommand({ type: 'open-continue-book', bookId: result.bookId })}
        data-testid="book-import-done-continue"
        className="gap-1.5 rounded-xl text-xs"
      >
        <BRANCH className="h-3.5 w-3.5" /> Дописать книгу
      </Button>
      <Button
        type="button"
        variant="outline"
        onClick={onRestart}
        data-testid="book-import-done-restart"
        className="rounded-xl text-xs"
      >
        Импортировать ещё
      </Button>
    </div>
  </div>
);
