import React from 'react';
import { Badge } from '../../ui/badge';
import { Checkbox } from '../../ui/checkbox';
import { TARGET_AUDIENCE_AGE_LABELS } from '../../../types/book';
import {
  describeIdeaFixes,
  type BookIdeaApplyGroups,
  type BookIdeaNormalization,
} from '../../../utils/bookIdea';
import {
  BRIEF_COMPONENT_LABELS,
  countRecognizedComponents,
  isBriefComplete,
  recognizedBriefGroups,
} from '../../../types/creativeBrief';
import { Note, NoteList } from '../../ui/note';
import { BookIdeaStyleCard } from './BookIdeaStyleCard';

/** Группы превью — автор сам решает, что попадёт в мастер. */
const GROUPS: Array<{ id: keyof BookIdeaApplyGroups; label: string }> = [
  { id: 'idea', label: 'Идея' },
  { id: 'audience', label: 'Аудитория' },
  { id: 'volume', label: 'Объём' },
  { id: 'brief', label: 'Замысел' },
];

export interface BookIdeaPreviewProps {
  /** Разобранный и нормализованный ответ модели. */
  result: BookIdeaNormalization;
  /** Что применить: галочки групп. */
  groups: BookIdeaApplyGroups;
  /** Переключение группы. */
  onToggleGroup: (id: keyof BookIdeaApplyGroups, next: boolean) => void;
  /** Что автор уже выбрал в мастере — превью честно говорит о замене. */
  current: { title?: string; genres?: string[] };
}

/**
 * Превью идеи: что именно попадёт в мастер.
 *
 * Три части одного ответа: сама идея (название, тип, логлайн, жанры, аудитория,
 * тон, объём), блок «Поправлено для совместимости» (чипы исправлений
 * нормализации) и группы-галочки применения. Поля, которые автор уже заполнил,
 * помечены «заменит ваше значение» — молчаливой подмены быть не должно.
 */
export const BookIdeaPreview: React.FC<BookIdeaPreviewProps> = ({
  result,
  groups,
  onToggleGroup,
  current,
}) => {
  const value = result.value;
  const fixes = describeIdeaFixes(result.fixes);

  return (
    <section
      data-testid="book-idea-preview"
      className="space-y-3 rounded-2xl bg-zinc-50 p-3.5 dark:bg-zinc-800/40"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-50">
          {value.title || 'Без названия'}
        </h3>
        <Badge variant="muted" size="sm">
          {value.kind === 'story' ? 'Рассказ' : value.kind === 'collection' ? 'Сборник' : 'Книга'}
        </Badge>
      </div>

      {value.logline && (
        <p className="text-xs leading-relaxed text-zinc-700 dark:text-zinc-200">
          {value.logline}
        </p>
      )}
      {value.synopsis && value.synopsis !== value.logline && (
        <p className="text-2xs leading-relaxed text-muted-foreground">{value.synopsis}</p>
      )}

      {value.genres.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.genres.map(genre => (
            <Badge key={genre} variant="neutral" size="sm">
              {genre}
            </Badge>
          ))}
        </div>
      )}

      <dl className="grid grid-cols-2 gap-2 text-2xs sm:grid-cols-4">
        <div className="min-w-0">
          <dt className="text-muted-foreground">Аудитория</dt>
          <dd className="truncate font-semibold text-zinc-800 dark:text-zinc-100">
            {TARGET_AUDIENCE_AGE_LABELS[value.age]}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-muted-foreground">Тон</dt>
          <dd className="truncate font-semibold text-zinc-800 dark:text-zinc-100">
            {value.tone || '—'}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-muted-foreground">Глав</dt>
          <dd className="font-semibold tabular-nums text-zinc-800 dark:text-zinc-100">
            {value.chapterCount}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-muted-foreground">Объём главы</dt>
          <dd className="font-semibold tabular-nums text-zinc-800 dark:text-zinc-100">
            {value.chapterWordRange.min}–{value.chapterWordRange.max} слов
          </dd>
        </div>
      </dl>

      {value.contentWarnings.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-2xs text-muted-foreground">Предупреждения:</span>
          {value.contentWarnings.map(tag => (
            <Badge key={tag} variant="warning" size="sm">
              {tag}
            </Badge>
          ))}
        </div>
      )}

      {/* Замысел приезжает тем же ответом, что и идея: те же разделы — та же
          основа структуры, что показывает панель брифа в книге. */}
      {value.brief && (
        <div
          data-testid="book-idea-brief"
          className="space-y-1.5 rounded-xl border border-zinc-200/80 p-2.5 dark:border-zinc-800"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-2xs font-semibold text-zinc-700 dark:text-zinc-200">Замысел</span>
            {/* Счётчик — только при нехватке разделов: «7 из 7» ничего не сообщает. */}
            {!isBriefComplete(value.brief) && (
              <span className="text-2xs tabular-nums text-warning dark:text-warning">
                {countRecognizedComponents(value.brief)} из {BRIEF_COMPONENT_LABELS.length}
              </span>
            )}
          </div>
          <ul className="space-y-1 text-2xs leading-relaxed text-zinc-600 dark:text-zinc-300">
            {recognizedBriefGroups(value.brief).map(group => (
              <li key={group.label}>
                <span className="font-medium text-zinc-700 dark:text-zinc-200">{group.label}:</span>{' '}
                {group.items.join('; ')}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Исправления нормализации: автор видит, что именно поправлено. */}
      {fixes.length > 0 && (
        <NoteList
          tone="attention"
          title="Поправлено для совместимости"
          items={fixes}
          testId="book-idea-fix"
        />
      )}

      {result.warnings.length > 0 && (
        <Note tone="note">
          <ul className="space-y-0.5">
            {result.warnings.map(warning => (
              <li key={warning}>· {warning}</li>
            ))}
          </ul>
        </Note>
      )}

      {/* Стиль — второй подарок того же ответа: своя галочка, потому что идею и
          манеру автор может хотеть по отдельности. */}
      {value.style && (
        <BookIdeaStyleCard
          profile={value.style}
          checked={groups.style}
          onToggle={next => onToggleGroup('style', next)}
        />
      )}

      <div className="space-y-1.5 border-t border-zinc-200/80 pt-3 dark:border-zinc-800">
        <span className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
          Что применить
        </span>
        <div className="flex flex-wrap items-center gap-3">
          {GROUPS.map(group => (
            <label
              key={group.id}
              className="flex cursor-pointer items-center gap-1.5 text-2xs font-medium text-zinc-700 dark:text-zinc-200"
            >
              <Checkbox
                checked={groups[group.id]}
                onCheckedChange={next => onToggleGroup(group.id, next === true)}
                data-testid={`book-idea-group-${group.id}`}
                className="h-3.5 w-3.5 rounded"
              />
              {group.label}
            </label>
          ))}
        </div>
        {groups.idea && (current.title || (current.genres?.length ?? 0) > 0) && (
          <p className="text-2xs leading-snug text-muted-foreground">
            Идея заменит уже заполненное
            {current.title ? ` название «${current.title}»` : ''}
            {current.genres && current.genres.length > 0
              ? `${current.title ? ' и' : ''} жанры (${current.genres.join(', ')})`
              : ''}
            .
          </p>
        )}
      </div>
    </section>
  );
};
