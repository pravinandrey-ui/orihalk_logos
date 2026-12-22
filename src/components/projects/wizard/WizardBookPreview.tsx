import type { FC } from 'react';
import { BookOpen, Layers, Radio, Wand2 } from 'lucide-react';
import type { BookForm, BookKind } from '../../../types/book';
import type { PromptSetId } from '../../../agents/prompts/sets/types';
import { PROMPT_SET_LABELS } from '../../../agents/prompts/sets/types';
import { BOOK_FORM_LABELS, bookForm } from '../../../data/workTypes';
import { countLabel } from '../../../utils/pluralize';

/**
 * Мини-карточка книги на шаге «Запуск».
 *
 * Смысл: перед кнопкой «Создать книгу» автор видит **что именно** создаётся —
 * тип, название, жанры, объём, набор промптов и канал. Раньше эти факты были
 * разбросаны по трём шагам, и проверить решение можно было только вернувшись.
 *
 * Это вид данных, а не ввод: карточка ничего не меняет и не дублирует «Итог» —
 * «Итог» объясняет последствия, карточка называет предмет.
 */
export interface WizardBookPreviewProps {
  kind: BookKind;
  form?: BookForm;
  title: string;
  genres: string[];
  targetChapterCount: number;
  /** Набор промптов, который получит книга. */
  promptSetId: PromptSetId;
  /** Канал прогона: считает `SetupWizard` (`generationChannel`). */
  channel: 'api' | 'external';
}

export const WizardBookPreview: FC<WizardBookPreviewProps> = ({
  kind,
  form,
  title,
  genres,
  targetChapterCount,
  promptSetId,
  channel,
}) => {
  const formLabel = BOOK_FORM_LABELS[form ?? bookForm({ kind })];
  // Состояние — с большой буквы и без родовой формы: карточка печатает факты
  // книги, а не реплики («жанры не выбраны» читалось подписью к иконке).
  const genreLine =
    genres.length === 0
      ? 'Жанры не выбраны'
      : genres.slice(0, 3).join(', ') + (genres.length > 3 ? '…' : '');

  return (
    <div
      data-testid="wizard-book-preview"
      className="space-y-1.5 rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-800/40"
    >
      <div className="flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
        <BookOpen className="h-3.5 w-3.5 shrink-0" />
        <span>{formLabel}</span>
      </div>
      <div className="min-w-0 break-words text-xs font-semibold leading-snug text-zinc-900 dark:text-zinc-100">
        {title.trim() || 'Без названия'}
      </div>
      <ul className="space-y-0.5 text-2xs text-muted-foreground">
        <li className="flex items-start gap-1.5">
          <Layers className="mt-px h-3 w-3 shrink-0" />
          <span className="min-w-0 break-words">
            {genreLine} · {countLabel(targetChapterCount, ['глава', 'главы', 'глав'])}
          </span>
        </li>
        <li className="flex items-start gap-1.5">
          <Wand2 className="mt-px h-3 w-3 shrink-0" />
          <span className="min-w-0 break-words">{PROMPT_SET_LABELS[promptSetId]}</span>
        </li>
        <li className="flex items-start gap-1.5">
          <Radio className="mt-px h-3 w-3 shrink-0" />
          <span className="min-w-0 break-words">
            {channel === 'external' ? 'Внешний чат' : 'API'}
          </span>
        </li>
      </ul>
    </div>
  );
};
