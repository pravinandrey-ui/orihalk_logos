/**
 * Шаг «Готово»: жанр и манера загруженной книги — в Библиотеке.
 *
 * Карточка отвечает на один вопрос: продолжение книги пойдёт в том же жанре и
 * той же манере? Поэтому регистрация включена по умолчанию и её видно: что
 * именно добавлено, одной строкой, и кнопка «Убрать из Библиотеки» рядом.
 *
 * **Кнопка спрашивает факт, а не память экрана.** Раньше её показывал флаг
 * `applied`, и любая перерисовка шага (возврат с «Результата», повторное
 * открытие свёрнутого мастера) гасила действие при живых записях в Библиотеке:
 * снять их было нечем. Теперь видимость решает `findImportLibraryRecords` —
 * «что из этого импорта уже лежит в оверлее»: имя жанра в `customGenres` и/или
 * пресет «Манера: …». Снятие удаляет ровно эти записи, канонический жанр не
 * трогается вовсе.
 *
 * Строка статуса при этом остаётся снимком «до» (`plan` считается один раз на
 * книгу): иначе после первой записи она переписалась бы на «добавлена только
 * манера» — то есть рассказывала бы не о том, что произошло, а о том, что
 * осталось.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { LIBRARY } from '../../../icons/semantics';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useLibraryStore } from '../../../../stores/useLibraryStore';
import { CANONICAL_GENRES } from '../../../../data/genreAliases';
import type { Book } from '../../../../types/book';
import {
  applyImportLibraryEntry,
  findImportLibraryRecords,
  importLibrarySource,
  planImportLibrary,
  removeImportLibraryRecords,
  type ImportLibraryPlan,
} from '../../../../utils/bookImport/libraryRegistration';

/**
 * Жанр «известен справочнику» проверяется по каноническому списку: если он там
 * есть, `customGenres` не трогаем — иначе встроенный жанр стал бы «Своим».
 */
function isKnownGenre(genre: string): boolean {
  return CANONICAL_GENRES.includes(genre);
}

/** Строка статуса: что именно легло в Библиотеку (и что не легло). */
function registrationText(plan: ImportLibraryPlan | null): string {
  if (!plan) return 'Регистрировать нечего — книга ещё не прочитана.';
  const genreAdded = !!plan.genre?.create;
  const mannerAdded = !!plan.preset;

  if (genreAdded && mannerAdded) {
    return `Жанр «${plan.genre!.name}» и пресет «${plan.preset!.name}» добавлены`;
  }
  if (genreAdded) return 'Манера не определялась — добавлен только жанр';
  if (mannerAdded) {
    return plan.genre
      ? 'Жанр уже есть в Библиотеке — добавлена только манера'
      : 'Жанр не указан — добавлена только манера';
  }
  return 'Добавлять нечего: жанр уже есть в Библиотеке, манера не определялась';
}

export const DoneLibraryCard: React.FC<{ book: Book | null }> = ({ book }) => {
  const [enabled, setEnabled] = useState(true);
  const [plan, setPlan] = useState<ImportLibraryPlan | null>(null);
  // Единственный путь записи Библиотеки — стор, поэтому факт читается оттуда же:
  // второй реестр «что мы добавили» разошёлся бы с оверлеем при первой отмене.
  const overlay = useLibraryStore(state => state.overlay);

  const source = useMemo(() => (book ? importLibrarySource(book) : null), [book]);
  const records = useMemo(
    () => (source ? findImportLibraryRecords(source, overlay) : { genre: null, preset: null }),
    [source, overlay]
  );
  const hasRecords = Boolean(records.genre || records.preset);

  // Снимок «до»: оверлей читается один раз, до первой записи.
  const initial = useMemo(
    () => (source ? planImportLibrary(source, useLibraryStore.getState().overlay, isKnownGenre) : null),
    [source]
  );

  useEffect(() => {
    if (!plan && initial) setPlan(initial);
  }, [initial, plan]);

  // Применение — одно место: тумблер ведёт к нему, «Убрать» тоже (через `enabled`).
  // План пересобирается по живому оверлею: после снятия `create` снова верен.
  useEffect(() => {
    if (!enabled || !source) return;
    applyImportLibraryEntry(
      planImportLibrary(source, useLibraryStore.getState().overlay, isKnownGenre)
    );
  }, [enabled, source]);

  if (!book) return null;

  return (
    <div
      data-testid="book-import-library-card"
      className="space-y-2 rounded-2xl border border-zinc-200 bg-white px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-900/60"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-100">
            <LIBRARY className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
            Жанр и манера — в Библиотеке
          </p>
          <p className="text-2xs leading-snug text-muted-foreground">
            Справочник жанров и пресетов узнает эту книгу: продолжение пойдёт в той же манере.
          </p>
        </div>
        <Switch
          checked={enabled}
          onCheckedChange={setEnabled}
          aria-label="Зарегистрировать жанр и манеру в Библиотеке"
          data-testid="book-import-library-toggle"
        />
      </div>

      {enabled ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-2xs text-zinc-600 dark:text-zinc-300" data-testid="book-import-library-status">
            {registrationText(plan)}
          </p>
          {hasRecords && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                removeImportLibraryRecords(records);
                // Тумблер показывает то же состояние, что и Библиотека: иначе
                // эффект выше вернул бы снятые записи на следующей перерисовке.
                setEnabled(false);
              }}
              data-testid="book-import-library-remove"
              className="h-6 rounded-lg px-2 text-2xs text-muted-foreground hover:text-danger"
            >
              Убрать из Библиотеки
            </Button>
          )}
        </div>
      ) : (
        <p className="text-2xs text-muted-foreground" data-testid="book-import-library-status">
          В Библиотеку ничего не добавлено — включите тумблер, чтобы вернуть запись.
        </p>
      )}
    </div>
  );
};
