import React from 'react';
import { INFO } from '../icons/uiGlyphs';
import { AI_GENERATE } from '../icons/semantics';
import { Button } from '../ui/button';
import { PROMPT_SET_GROUPS, PROMPT_SET_LABELS, type PromptSetId } from '../../agents/prompts/sets/types';
import { PromptSetSelect } from './PromptSetSelect';

/**
 * Раздел «Набор книги» в «Деталях → Агенты».
 *
 * Это запись в документ книги (`book.promptSetId`), а не переключение просмотра:
 * селектор выше («Набор, который я редактирую») меняет только то, **что вы
 * редактируете**, а этот раздел — на каких текстах книга работает. Поэтому у них
 * разные заголовки и разные последствия, и они не сливаются в одну строку.
 *
 * Вторая часть — инлайн-подсказка (не тост): правки автора остались в базовом
 * наборе, а книга уже на жанровом. Копирование переносит только отличия от
 * дефолтов, а не весь базовый набор.
 */
export const BookPromptSetSection: React.FC<{
  /** Открыта ли книга: без неё набор задаётся типом при создании. */
  hasBook: boolean;
  /** Название открытой книги — раздел называет, чей это набор. */
  bookTitle?: string;
  /** Набор книги — из `resolvePromptSetId(book)`. */
  bookSetId: PromptSetId;
  /** У сборника набор задан типом: менять нечем. */
  locked: boolean;
  /** Жанровая рекомендация, если она отличается от текущего набора. */
  suggestedSetId?: PromptSetId;
  /** Показать подсказку про правки, оставшиеся в базовом наборе. */
  showBaseEdits: boolean;
  onChange: (setId: PromptSetId) => void;
  onCopyBaseEdits: () => void;
}> = ({
  hasBook,
  bookTitle,
  bookSetId,
  locked,
  suggestedSetId,
  showBaseEdits,
  onChange,
  onCopyBaseEdits,
}) => (
  <>
    <div className="space-y-1.5 border-t border-zinc-100 pt-2.5 dark:border-zinc-800">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-100">
          {bookTitle && hasBook ? `Набор книги · «${bookTitle}»` : 'Набор книги'}
        </span>
        {hasBook && !locked && (
          <div className="flex items-center gap-1.5">
            {suggestedSetId && suggestedSetId !== bookSetId && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => onChange(suggestedSetId)}
                className="h-6 rounded-lg px-2 text-2xs text-primary hover:text-primary"
              >
                Жанр рекомендует: {PROMPT_SET_LABELS[suggestedSetId]}
              </Button>
            )}
            <PromptSetSelect
              value={bookSetId}
              onChange={onChange}
              ariaLabel="Набор книги"
              testId="book-prompt-set"
            />
          </div>
        )}
      </div>

      {!hasBook ? (
        <p className="text-2xs leading-snug text-muted-foreground">
          Книга не открыта — набор выбирается по типу произведения при создании.
        </p>
      ) : (
        <>
          <p className="text-2xs leading-snug text-zinc-600 dark:text-zinc-300">
            Сейчас:{' '}
            <strong className="text-zinc-800 dark:text-zinc-100">
              {PROMPT_SET_LABELS[bookSetId]}
            </strong>
            {locked && ' — задан типом произведения'}
          </p>
          <p className="text-2xs leading-snug text-muted-foreground">
            Смена применится ко всей книге: агенты возьмут тексты из выбранного набора.
          </p>
        </>
      )}
    </div>

    {showBaseEdits && hasBook && !locked && PROMPT_SET_GROUPS[bookSetId] === 'genre' && (
      <div
        data-testid="agent-base-edits-hint"
        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200 border-l-4 border-l-primary bg-zinc-50 px-3 py-2 text-2xs text-zinc-700 dark:border-zinc-800 dark:border-l-primary dark:bg-zinc-800/40 dark:text-zinc-200"
      >
        <span className="flex items-start gap-2">
          <INFO className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Ваши правки промптов лежат в базовом наборе — этот набор работает на жанровых
          текстах.
        </span>
        <Button
          size="sm"
          variant="outline"
          onClick={onCopyBaseEdits}
          className="h-7 shrink-0 gap-1 rounded-lg text-2xs"
        >
          <AI_GENERATE className="h-3.5 w-3.5" /> Скопировать мои правки базового набора в этот
        </Button>
      </div>
    )}
  </>
);
