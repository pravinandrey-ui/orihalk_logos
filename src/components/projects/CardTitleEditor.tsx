import React, { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { useBookStore } from '../../stores/useBookStore';
import { BOOK_TITLE_MAX, normalizeBookTitle } from '../../utils/bookTitle';
import { PENCIL } from '../icons/uiGlyphs';
import { DropdownMenuItem } from '../ui/dropdown-menu';

/**
 * Название книги в карточке списка «Книги» — единственное место правки.
 *
 * В шапке рабочей зоны правки больше нет: блок названия живёт в `hidden
 * lg:flex phone:flex`, и на 768–1023 px (окно автора, открытые DevTools) его
 * просто не видно. Карточка — то место, где книга уже названа, поэтому вход
 * один и там же: «⋯» → «Переименовать…» → инлайн-поле вместо `<h3>`.
 *
 * Клавиши: Enter — сохранить, Escape — отменить, уход фокуса — сохранить
 * непустое (пустое = отмена, а не «стереть название»). Значение не изменилось —
 * просто выходим: ни записи, ни тоста.
 *
 * Отказы — словами, инлайном под полем: молчаливая красная рамка читалась как
 * «ничего не произошло», а это и была главная жалоба. Пишет название только
 * стор (`renameBook`); тост про запись Библиотеки показывает он же — это
 * следствие, которого в карточке не видно.
 */

export interface CardTitleEditorProps {
  bookId: string;
  title: string;
  /** Правка начата пунктом меню карточки. */
  editing: boolean;
  /** Правка закончена (сохранением, отменой или отказом, который её закрыл). */
  onFinish: () => void;
}

const TITLE_CLASS =
  'mb-1.5 line-clamp-2 text-base font-bold leading-snug text-zinc-900 dark:text-zinc-100';

const EMPTY_TITLE_TEXT = 'Название не может быть пустым';
/** Отказ стора: черновик мастера или книга не найдена — причина словами. */
const REJECTED_TEXT = 'Не удалось переименовать книгу';

export const CardTitleEditor: React.FC<CardTitleEditorProps> = ({
  bookId,
  title,
  editing,
  onFinish,
}) => {
  const renameBook = useBookStore(state => state.renameBook);
  const [draft, setDraft] = useState(title);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  /** Escape не должен догоняться уходом фокуса: отмена сильнее сохранения. */
  const cancelledRef = useRef(false);
  /** Ошибка уже показана: пустой blur после Enter не должен закрывать правку. */
  const errorRef = useRef(false);

  // Название могло измениться снаружи (другой вход, импорт) — черновик следует
  // за ним, пока правка не начата.
  useEffect(() => {
    if (!editing) {
      setDraft(title);
      setError(null);
      errorRef.current = false;
    }
  }, [editing, title]);

  useEffect(() => {
    if (!editing) return;
    const input = inputRef.current;
    input?.focus();
    // Текст выделен целиком: «переименовать» — это заменить, а не дописать.
    input?.select();
  }, [editing]);

  /**
   * Сохранить значение. `false` — правка осталась открытой.
   *
   * Значение передаётся явно: Enter/blur читают `currentTarget.value`, а не
   * React-состояние. Под нагрузкой `setDraft` из `onChange` мог ещё не
   * примениться, и пустое поле сохранялось как старое название — редактор
   * закрывался, хотя должен был показать ошибку.
   */
  const commit = (value: string = draft): boolean => {
    const clean = normalizeBookTitle(value);
    if (!clean) {
      errorRef.current = true;
      setError(EMPTY_TITLE_TEXT);
      return false;
    }
    // То же название — выход без записи и без тоста.
    errorRef.current = false;
    if (clean === title) {
      onFinish();
      return true;
    }
    if (renameBook(bookId, clean)) {
      onFinish();
      return true;
    }
    errorRef.current = true;
    setError(REJECTED_TEXT);
    return false;
  };

  if (!editing) {
    return (
      <h3 data-testid={`project-title-${bookId}`} title={title} className={TITLE_CLASS}>
        {title}
      </h3>
    );
  }

  return (
    <div className="mb-1.5">
      <input
        ref={inputRef}
        data-testid={`project-title-input-${bookId}`}
        value={draft}
        maxLength={BOOK_TITLE_MAX}
        aria-label="Название книги"
        aria-invalid={error ? true : undefined}
        onChange={event => {
          setDraft(event.target.value);
          if (error) {
            errorRef.current = false;
            setError(null);
          }
        }}
        onKeyDown={event => {
          if (event.key === 'Enter') {
            event.preventDefault();
            commit(event.currentTarget.value);
            return;
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            cancelledRef.current = true;
            onFinish();
          }
        }}
        onBlur={event => {
          if (cancelledRef.current) {
            cancelledRef.current = false;
            return;
          }
          // Уход фокуса с пустым значением — отмена, а не «стереть название».
          // Проверяем не в момент blur, а после кадра: Playwright/React могли
          // временно очистить поле перед вводом, и мгновенное закрытие правки
          // съедало уже набранный текст. Если ошибка уже показана (Enter по
          // пустому полю), фокус возвращаем, а правку не закрываем.
          if (!normalizeBookTitle(event.currentTarget.value)) {
            const input = event.currentTarget;
            window.setTimeout(() => {
              if (!input.isConnected) return;
              if (normalizeBookTitle(input.value)) return;
              if (errorRef.current) {
                inputRef.current?.focus();
                return;
              }
              onFinish();
            }, 0);
            return;
          }
          commit(event.currentTarget.value);
        }}
        className={cn(
          'w-full min-w-0 rounded-lg border bg-white px-2 py-1 text-base font-bold leading-snug text-zinc-900 outline-none dark:bg-zinc-900 dark:text-zinc-100',
          error ? 'border-danger' : 'border-primary/40'
        )}
      />
      {error ? (
        <p
          data-testid={`project-title-error-${bookId}`}
          className="mt-1 text-2xs leading-snug text-danger"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
};

/**
 * Пункт «⋯» карточки, который открывает правку названия.
 *
 * Живёт рядом с полем, а не в списке прочих действий: вход и правка — одна
 * ответственность. У черновика мастера пункт выключен с причиной в самом пункте
 * (выключенный пункт без причины читается как поломка).
 */
export interface CardRenameMenuItemProps {
  bookId: string;
  /** Черновик мастера: название задаёт мастер настройки. */
  draft: boolean;
  onStart: () => void;
}

export const CardRenameMenuItem: React.FC<CardRenameMenuItemProps> = ({
  bookId,
  draft,
  onStart,
}) => (
  <DropdownMenuItem
    onClick={onStart}
    disabled={draft}
    data-testid={`project-rename-${bookId}`}
    className="items-start gap-2 text-xs"
  >
    <PENCIL className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
    <span className="min-w-0">
      <span className="block">Переименовать…</span>
      <span className="block text-2xs leading-snug text-muted-foreground">
        {draft ? 'Название задаёт мастер настройки' : 'Только название — текст и Библия не меняются'}
      </span>
    </span>
  </DropdownMenuItem>
);
