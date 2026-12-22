import React from 'react';
import { Sparkles, Wand2 } from 'lucide-react';
import { DialogDescription, DialogHeader, DialogTitle } from '../../ui/dialog';
import { Button } from '../../ui/button';
import { WizardStepper } from './WizardStepper';
import type { WizardStepDefinition } from './WizardStepper';
import { formatClockTime } from '../../../utils/time';
import type { BookForm, BookKind } from '../../../types/book';

/** Родительный падеж для заголовка: мастер настройки чего? */
const WORK_NOUN: Record<BookForm, string> = {
  novel: 'романа',
  novella: 'повести',
  story: 'рассказа',
  collection: 'сборника',
  other: 'произведения',
};

const KIND_TO_FORM: Record<BookKind, BookForm> = {
  book: 'novel',
  story: 'story',
  collection: 'collection',
};

export interface WizardHeaderProps {
  /** Тип произведения: заголовок мастера называет именно его. */
  kind: BookKind;
  /** Авторский тип, если выбран (роман/повесть/…). */
  form?: BookForm;
  /** Шаги текущего режима (у авторского мастера один короткий экран). */
  steps: readonly WizardStepDefinition[];
  /** Индекс текущего шага мастера. */
  step: number;
  /** Переход к пройденному шагу. */
  onSelectStep: (index: number) => void;
  /** Блокировка навигации на время создания книги. */
  disabled?: boolean;
  /** Открыть диалог «Придумать с ИИ» — доступен в режимах с ИИ. */
  onOpenBookIdea: () => void;
  /** Показывать ли вход «Придумать с ИИ» (в лёгком режиме его нет). */
  showBookIdea?: boolean;
  /** Когда черновик записан — тихая служебная строка, не тост. */
  draftSavedAt?: number | null;
  /** Мастер открыт поверх книги-черновика. */
  resuming?: boolean;
  /**
   * Черновик ранней версии схемы: книга есть, поля не восстановлены. Не ошибка
   * и не алерт — одна тихая строка в шапке.
   */
  staleDraft?: boolean;
  /** Другая незавершённая настройка в библиотеке — строка-ссылка. */
  otherDraft?: { id: string; title: string } | null;
  onResumeDraft?: (bookId: string) => void;
}

/**
 * Фиксированная шапка мастера настройки книги: заголовок, «Придумать с ИИ» и
 * навигация по шагам — вне прокручиваемой области.
 *
 * Живёт отдельным файлом, потому что шапка не зависит от состояния мастера:
 * здесь только индекс шага, переход и запуск диалога идеи. Все поля и сторы
 * остаются в `SetupWizard`.
 */
export const WizardHeader: React.FC<WizardHeaderProps> = ({
  kind,
  form,
  steps,
  step,
  onSelectStep,
  disabled,
  onOpenBookIdea,
  showBookIdea = true,
  draftSavedAt,
  resuming = false,
  staleDraft = false,
  otherDraft,
  onResumeDraft,
}) => (
  // Правый отступ резервирует место под крестик Radix Dialog (`right-4 top-4`):
  // заголовок и кнопка закрытия не накладываются друг на друга.
  <div className="min-w-0 border-b border-zinc-200/80 bg-zinc-50/70 pb-4 pl-4 pr-12 pt-5 dark:border-zinc-800 dark:bg-zinc-900/40 sm:pl-6 sm:pr-14">
    <DialogHeader className="space-y-0">
      <div className="flex items-start gap-3">
        <div className="shrink-0 rounded-2xl bg-primary p-2.5 text-primary-foreground">
          <Wand2 className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <DialogTitle className="text-base font-bold leading-tight text-zinc-900 dark:text-zinc-100 sm:text-lg">
            Мастер настройки {WORK_NOUN[form ?? KIND_TO_FORM[kind]]}
          </DialogTitle>
          <DialogDescription className="mt-0.5 text-2xs leading-snug text-muted-foreground dark:text-muted-foreground sm:text-xs">
            Всё необязательно: отметьте, что полезно, и переходите к письму
          </DialogDescription>
          {/* Тихая служебная строка: черновик уже сохранён, при закрытии спрашивать
              не о чем. Без спиннера на каждое нажатие — это фон, а не событие. */}
          {staleDraft ? (
            <div
              data-testid="wizard-draft-stale"
              className="mt-1 text-2xs text-zinc-400 dark:text-muted-foreground"
            >
              Черновик ранней версии: поля не восстановлены
            </div>
          ) : (
            (draftSavedAt || resuming) && (
              <div
                data-testid="wizard-draft-status"
                className="mt-1 text-2xs tabular-nums text-zinc-400 dark:text-muted-foreground"
              >
                {draftSavedAt
                  ? `Черновик сохраняется · ${formatClockTime(draftSavedAt)}`
                  : 'Черновик восстановлен — поля вернулись на сохранённом шаге'}
              </div>
            )
          )}
        </div>
        {/* Второй вход не нужен: «Придумать с ИИ» живёт здесь и работает на
            любом шаге — идея не привязана к текущему экрану. */}
        {showBookIdea && (
          <Button
            variant="outline"
            size="xs"
            onClick={onOpenBookIdea}
            disabled={disabled}
            data-testid="wizard-book-idea-open"
            className="shrink-0 gap-1.5 text-2xs"
          >
            <Sparkles className="text-primary" />
            <span className="leading-none">Придумать с ИИ</span>
          </Button>
        )}
      </div>
    </DialogHeader>

    {/* Навигация по шагам в стиле PipelineStepper: соседи (md+), карточка
        текущего шага со счётчиком и раскрывающимся списком всех шагов. */}
    <div className="mt-4">
      <WizardStepper
        steps={steps}
        currentIndex={step}
        onSelectStep={onSelectStep}
        disabled={disabled}
      />
    </div>

    {/* Библиотека помнит незавершённую настройку: второй вход ведёт прямо в неё. */}
    {otherDraft && onResumeDraft && (
      <div className="mt-2 text-2xs text-muted-foreground dark:text-muted-foreground">
        Есть незавершённая настройка «{otherDraft.title}» ·{' '}
        <button
          type="button"
          onClick={() => onResumeDraft(otherDraft.id)}
          data-testid="wizard-resume-other"
          className="font-medium text-primary underline-offset-2 hover:underline"
        >
          Продолжить
        </button>
      </div>
    )}
  </div>
);
