import React, { useMemo } from 'react';
import { CatalogBrowser } from '../../../pickers/CatalogBrowser';
import { Badge } from '../../../ui/badge';
import { GenreInfoCard } from '../../../style/GenreInfoCard';
import { StyleProfileView } from '../StyleProfileView';
import { LibraryRow } from '../LibraryRow';
import { GenreDiff, ProfileDiff } from './ImportDiff';
import type { ImportCandidate } from './types';

/**
 * Предпросмотр разобранной пачки: строка = кандидат, панель = то, что он изменит.
 *
 * Кнопка «Изменения» из строки убрана: дифф «было → станет» — это и есть причина
 * открыть панель, поэтому он виден всегда. В строке остались имя, бейдж «Станет
 * правкой» / «Новая запись» и чекбокс «Принять»: решение принимается по одной
 * записи, а применяется пачкой.
 */
export const ImportPreviewList: React.FC<{
  candidates: ImportCandidate[];
  acceptedKeys: Set<string>;
  onToggle: (key: string) => void;
  onSetAll: (accepted: boolean) => void;
}> = ({ candidates, acceptedKeys, onToggle, onSetAll }) => {
  const items = useMemo(
    () =>
      candidates.map(candidate => ({
        id: candidate.key,
        label: candidate.title,
        candidate,
      })),
    [candidates]
  );

  const acceptedCount = candidates.filter(item => acceptedKeys.has(item.key)).length;
  const acceptedUpdates = candidates.filter(
    item => item.override && acceptedKeys.has(item.key)
  ).length;

  if (candidates.length === 0) {
    return (
      <p className="rounded-2xl bg-zinc-50 p-6 text-center text-xs text-muted-foreground dark:bg-zinc-800/40">
        В ответе не нашлось ни одной корректной записи.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span data-testid="import-preview-summary" className="text-2xs text-muted-foreground">
          Принято {acceptedCount} из {candidates.length}
          {acceptedUpdates > 0 && <span className="text-primary"> · обновится {acceptedUpdates}</span>}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onSetAll(true)}
            className="rounded-lg px-2 py-1 text-2xs font-medium text-primary hover:text-primary"
          >
            Выбрать все
          </button>
          <button
            type="button"
            onClick={() => onSetAll(false)}
            className="rounded-lg px-2 py-1 text-2xs font-medium text-muted-foreground hover:text-zinc-800 dark:hover:text-zinc-200"
          >
            Снять все
          </button>
        </div>
      </div>

      <CatalogBrowser<(typeof items)[number]>
        items={items}
        listTestId="import-preview-list"
        detailTestId="import-preview-detail"
        listClassName="space-y-1 sm:max-h-64"
        detailPlaceholder="Наведите кандидата — операторы, жанр и дифф «было → станет» появятся здесь."
        renderRow={(item, state) => {
          const candidate = item.candidate;
          const accepted = acceptedKeys.has(candidate.key);
          return (
            <LibraryRow
              testId={`import-candidate-${candidate.key}`}
              rowTestId={`import-candidate-row-${candidate.key}`}
              selectLabel={`Принять ${candidate.title}`}
              selectMode
              selected={accepted}
              onSelect={() => onToggle(candidate.key)}
              focused={state.focused}
              onOpen={state.onFocus}
              title={candidate.title}
              badges={
                candidate.override ? (
                  <Badge variant="accent" size="sm">
                    Станет правкой
                  </Badge>
                ) : (
                  <Badge variant="success" size="sm">
                    Новая запись
                  </Badge>
                )
              }
              hint={
                candidate.profile
                  ? `${candidate.profile.style.tonality} · темп ${candidate.profile.style.tempo}`
                  : candidate.genreAfter?.description
              }
            />
          );
        }}
        renderDetail={item => {
          const candidate = item.candidate;
          return (
            <div className="space-y-2">
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                  {candidate.title}
                </span>
                {candidate.override ? (
                  <Badge variant="accent" size="sm">
                    Станет правкой
                  </Badge>
                ) : (
                  <Badge variant="success" size="sm">
                    Новая запись
                  </Badge>
                )}
              </span>

              {/* Панель стиля одна на все разделы: те же жанры, операторы,
                  «Избегать» и образец, что в Библиотеке. */}
              {candidate.profile && (
                <StyleProfileView profile={candidate.profile} compactGenres />
              )}

              {candidate.genreAfter && (
                <div className="rounded-xl border border-zinc-200 bg-white p-2.5 dark:border-zinc-800 dark:bg-zinc-900">
                  <GenreInfoCard entry={candidate.genreAfter} />
                </div>
              )}

              {/* Дифф виден всегда: он и есть причина смотреть панель. */}
              {candidate.genreAfter && (
                <GenreDiff before={candidate.genreBefore ?? null} after={candidate.genreAfter} />
              )}
              {candidate.profileBefore && candidate.profile && (
                <ProfileDiff before={candidate.profileBefore} after={candidate.profile} />
              )}
            </div>
          );
        }}
      />
    </div>
  );
};
