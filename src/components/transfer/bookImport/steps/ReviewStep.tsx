/**
 * Шаг «Результат»: метаданные правятся здесь, Библия — только читается.
 *
 * Название, жанр и синопсис — это то, что модель угадывает хуже всего, поэтому
 * они редактируемы. Библия не редактируется намеренно: она уже слита тем же
 * `mergeEntities`, и правки сущностей делаются в книге, где есть провенанс и
 * журнал изменений.
 */
import React from 'react';
import { PencilLine, Sparkles } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { ImportEntityPreview } from '../ImportEntityPreview';
import { IssuesSummary } from './analysis/AnalysisIssues';
import type {
  ImportIssue,
  ImportIssueDecision,
  ImportedBookMeta,
} from '../../../../types/bookImport';
import type { ParsedChapter } from '../../../../utils/manuscriptImport/types';
import type { EntitiesState } from '../../../../types/entities';
import { canonicalizeGenre } from '../../../../data/genreAliases';
import { countWords } from '../../../../utils/words';
import { PROMPT_SET_LABELS, normalizePromptSetId } from '../../../../agents/prompts/sets/types';
import { styleHintsSummary, type StyleHints } from '../../../../utils/bookImport/styleHints';
import { suggestedPromptSetId } from '../../../../data/workTypes';

interface ReviewStepProps {
  meta: ImportedBookMeta;
  chapters: ParsedChapter[];
  entities: EntitiesState;
  /** Наблюдения стиля: строка сводки показывает, что уедет в промпты. */
  styleHints?: StyleHints | null;
  /** Замечания аналитика: импорт их не применяет, применяет автор. */
  issues?: ImportIssue[];
  /** Решения по замечаниям: та же пара кнопок, что на шаге «Анализ». */
  issueDecisions: Record<string, ImportIssueDecision>;
  onDecideIssue: (issue: ImportIssue, decision: ImportIssueDecision) => void;
  /** Канал без ИИ: замечаний нет, и это честная подпись, а не «всё хорошо». */
  heuristic?: boolean;
  onPatch: (patch: Partial<ImportedBookMeta>) => void;
}

export const ReviewStep: React.FC<ReviewStepProps> = ({
  meta,
  chapters,
  entities,
  styleHints,
  issues,
  issueDecisions,
  onDecideIssue,
  heuristic,
  onPatch,
}) => {
  const words = chapters.reduce((sum, chapter) => sum + countWords(chapter.text), 0);
  const setLabel =
    PROMPT_SET_LABELS[
      normalizePromptSetId(styleHints?.promptSetId ?? suggestedPromptSetId({ genre: meta.genre, kind: meta.kind }))
    ];

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1">
          <span className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">Название</span>
          <Input
            value={meta.title}
            data-testid="book-import-title"
            onChange={event => onPatch({ title: event.target.value })}
            className="h-8 rounded-xl text-xs"
          />
        </label>
        <label className="space-y-1">
          <span className="flex items-center gap-1 text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
            <Sparkles className="h-3 w-3 text-primary" aria-hidden="true" /> Жанр
          </span>
          <Input
            value={meta.genre}
            data-testid="book-import-genre"
            // Канонизация — в `genreAliases`: «роман-фэнтези» и «фэнтези» не должны
            // становиться двумя жанрами в библиотеке.
            onBlur={() => onPatch({ genre: canonicalizeGenre(meta.genre, { silent: true }) })}
            onChange={event => onPatch({ genre: event.target.value })}
            className="h-8 rounded-xl text-xs"
          />
        </label>
      </div>

      <label className="block space-y-1">
        <span className="flex items-center gap-1 text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
          <PencilLine className="h-3 w-3 text-primary" aria-hidden="true" /> Синопсис
        </span>
        <textarea
          value={meta.synopsis}
          data-testid="book-import-synopsis"
          onChange={event => onPatch({ synopsis: event.target.value })}
          className="h-24 w-full resize-none rounded-xl border border-zinc-200 bg-white p-2 text-2xs text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200"
        />
      </label>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/40">
        <span className="text-2xs text-zinc-700 dark:text-zinc-200">
          Глав: <span className="font-semibold">{chapters.length}</span> · слов:{' '}
          <span className="font-semibold">{words.toLocaleString('ru-RU')}</span>
        </span>
        <SegmentedControl
          value={meta.kind === 'story' ? 'story' : 'book'}
          onChange={next => onPatch({ kind: next === 'story' ? 'story' : 'book' })}
          ariaLabel="Форма произведения"
          size="sm"
          options={[
            { id: 'book', label: 'Книга', testId: 'book-import-kind-book' },
            { id: 'story', label: 'Рассказ', testId: 'book-import-kind-story' },
          ]}
        />
      </div>

      {/* Что именно уедет в промпты: без этой строки автор узнавал о манере и
          объёме уже в книге, когда продолжение писалось «по жанру». */}
      <p className="text-2xs text-muted-foreground" data-testid="book-import-style-summary">
        {styleHintsSummary(styleHints, setLabel)}
      </p>

      <IssuesSummary
        issues={issues ?? []}
        heuristic={heuristic}
        decisions={issueDecisions}
        onDecide={onDecideIssue}
      />

      {heuristic && (
        <p
          data-testid="book-import-heuristic-bible-note"
          className="rounded-2xl border border-warning/25 bg-warning/10 p-3 text-2xs leading-relaxed text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning"
        >
          Библия не собрана: канал «Без ИИ» не извлекает сущности, а угадывать имена по
          заглавным буквам — значит класть в канон «Тогда» и «Мне». Добавьте сущности вручную
          или запустите анализ через ИИ.
        </p>
      )}

      <ImportEntityPreview entities={entities} />
    </div>
  );
};
