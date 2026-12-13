/**
 * Вход в сохранённый разбор: «Продолжить разбор „Название“» / «Начать заново».
 *
 * Черновик переживает перезагрузку (`utils/bookImport/draft.ts`), но мастер не
 * открывается сам на середине шага: автор решает, вернуться к прошлой рукописи
 * или начать с нового файла. Счётчик наборов — чтобы выбор был предметным.
 */
import React from 'react';
import { Button } from '@/components/ui/button';
import { HISTORY } from '@/components/icons/semantics';
import type { BookImportDraft } from '../../../utils/bookImport/draft';
import { windowsProgressLabel } from '../../../utils/bookImport/labels';

interface DraftResumeBannerProps {
  draft: BookImportDraft;
  onResume: () => void;
  onRestart: () => void;
}

export const DraftResumeBanner: React.FC<DraftResumeBannerProps> = ({
  draft,
  onResume,
  onRestart,
}) => {
  const title = draft.manuscript.suggestedTitle || draft.manuscript.fileName;
  const total = draft.windows.length;
  const done = draft.results.length;
  return (
    <div
      data-testid="book-import-draft-banner"
      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-primary/30 bg-primary/5 px-3 py-2 text-2xs"
    >
      <span className="flex min-w-0 items-center gap-1.5 text-zinc-700 dark:text-zinc-200">
        <HISTORY className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
        <span className="min-w-0 truncate">
          Продолжить разбор «{title}»
          {total > 0 ? `: ${windowsProgressLabel(done, total)}` : ''}
        </span>
      </span>
      <span className="flex shrink-0 gap-1.5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRestart}
          data-testid="book-import-draft-restart"
          className="h-7 rounded-lg text-2xs"
        >
          Начать заново
        </Button>
        <Button
          type="button"
          size="sm"
          onClick={onResume}
          data-testid="book-import-draft-resume"
          className="h-7 rounded-lg text-2xs"
        >
          Продолжить
        </Button>
      </span>
    </div>
  );
};
