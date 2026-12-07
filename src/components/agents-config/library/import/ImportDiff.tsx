import React from 'react';
import { ArrowRight } from 'lucide-react';
import type { AuthorStyleProfile } from '../../../../data/schemas';
import type { GenreReferenceEntry } from '../../../../data/genreReference';
import { cn } from '@/lib/utils';

/**
 * Дифф «было → станет» для панели предпросмотра.
 *
 * Раньше он прятался за кнопкой «Изменения» в строке: чтобы понять, что именно
 * изменится, нужно было нажать кнопку в каждой записи. Теперь дифф — часть
 * панели и виден всегда: за этим панель и открывают.
 */

const DiffShell: React.FC<{
  changed: boolean;
  testId: string;
  before: string;
  after: string;
  extra?: React.ReactNode;
}> = ({ changed, testId, before, after, extra }) => (
  <div
    data-testid={testId}
    className={cn(
      'rounded-xl border p-2.5 text-2xs leading-relaxed',
      changed
        ? 'border-info/25 bg-info/10 dark:border-info/30 dark:bg-info/15'
        : 'border-zinc-200 bg-zinc-50/60 dark:border-zinc-800 dark:bg-zinc-900/40'
    )}
  >
    <div className="flex flex-wrap items-start gap-2">
      <span className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
        Было
      </span>
      <span className="text-muted-foreground line-through">{before}</span>
      <ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      <span className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
        Станет
      </span>
      <span className="font-medium text-zinc-800 dark:text-zinc-100">{after}</span>
    </div>
    {extra}
  </div>
);

/** Дифф обогащения жанра: описание и ориентиры. */
export const GenreDiff: React.FC<{
  before: GenreReferenceEntry | null;
  after: GenreReferenceEntry;
}> = ({ before, after }) => {
  const beforeDescription = before?.description?.trim() || '—';
  const afterDescription = after.description.trim() || '—';
  const beforeLandmarks = before?.landmarks ?? [];
  const afterLandmarks = after.landmarks;
  const changed =
    beforeDescription !== afterDescription ||
    beforeLandmarks.join('; ') !== afterLandmarks.join('; ');

  return (
    <DiffShell
      testId="import-genre-diff"
      changed={changed}
      before={beforeDescription}
      after={afterDescription}
      extra={
        afterLandmarks.length > 0 ? (
          <p className="mt-1 text-2xs text-muted-foreground">
            Ориентиры: {afterLandmarks.join('; ')}
          </p>
        ) : null
      }
    />
  );
};

/**
 * Дифф профиля автора или пресета: сравниваем ключевые подписи манеры, а не весь
 * JSON — правится обычно именно они.
 */
export const ProfileDiff: React.FC<{
  before: AuthorStyleProfile;
  after: AuthorStyleProfile;
}> = ({ before, after }) => {
  const describe = (profile: AuthorStyleProfile) =>
    `${profile.style.tonality.trim() || '—'}; темп ${profile.style.tempo}`;
  const beforeText = describe(before);
  const afterText = describe(after);

  return (
    <DiffShell
      testId="import-profile-diff"
      changed={beforeText !== afterText}
      before={beforeText}
      after={afterText}
    />
  );
};
