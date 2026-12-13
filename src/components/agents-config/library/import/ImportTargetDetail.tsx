import React from 'react';
import type { AuthorStylePreset } from '../../../../data/schemas';
import type { GenreReferenceEntry } from '../../../../data/genreReference';
import { GenreInfoCard } from '../../../style/GenreInfoCard';
import { StyleProfileView } from '../StyleProfileView';
import { syntheticProfileFromPreset } from '../../../../utils/catalogOverlay';
import type { LibraryImportKind } from '../../../../types/libraryImport';

/**
 * Панель цели обогащения: что у записи **уже есть**.
 *
 * Зачем: имя в чекбоксе не отвечает на вопрос «а что там сейчас?». Автор выбирает
 * цель, чтобы дополнить её, а не открыть заново, — поэтому в панели описание
 * жанра или операторы манеры и одна строка о правиле совпадения имён (иначе
 * модель вернёт другое имя и запись станет новой).
 *
 * Манеру собирает тот же `StyleProfileView`, что и панели Библиотеки.
 */
export const ImportTargetDetail: React.FC<{
  kind: LibraryImportKind;
  name: string;
  genre?: GenreReferenceEntry | null;
  preset?: AuthorStylePreset;
}> = ({ kind, name, genre, preset }) => {
  const rule = (
    <p className="text-2xs leading-snug text-muted-foreground">
      Модель вернёт то же название — иначе предупреждение в предпросмотре.
    </p>
  );

  if (kind === 'genres') {
    return (
      <div className="space-y-2">
        <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">{name}</span>
        {genre ? (
          <GenreInfoCard entry={genre} />
        ) : (
          <p className="text-2xs text-muted-foreground">
            В справочнике описания пока нет — обогащение его и создаст.
          </p>
        )}
        {rule}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">{name}</span>
      {preset ? (
        <StyleProfileView profile={syntheticProfileFromPreset(preset)} />
      ) : (
        <p className="text-2xs text-muted-foreground">Манера не найдена.</p>
      )}
      {rule}
    </div>
  );
};
