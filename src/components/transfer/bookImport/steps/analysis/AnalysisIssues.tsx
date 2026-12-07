/**
 * Замечания аналитика к загруженному тексту — совет, а не правка.
 *
 * Импорт ничего не переписывает: у ревизора свой жанр (патчи, `Chapter.stageMarks`),
 * а здесь автор получает главу, тип, цитату и готовую формулировку правки.
 *
 * Решение принимает автор, и решений два: **«В книгу»** — замечание станет
 * заметкой главы (`Chapter.styleFeedback.notes`, `origin: 'import'`), чтобы позже
 * переписать главу по замечанию, и **«Игнорировать»** — замечание остаётся
 * видимым в разборе, но заметкой не становится. Поведение по умолчанию —
 * «в книгу»: отчёт аналитика не теряется молча.
 *
 * Кнопки «Скопировать правку» здесь больше нет: в разборе её некуда вставлять, а
 * второй способ унести замечание из мастера только размывал решение.
 */
import React from 'react';
import { CollapsibleSection } from '@/components/ui/collapsible-section';
import { cn } from '@/lib/utils';
import type {
  ImportIssue,
  ImportIssueDecision,
  ImportIssueSeverity,
} from '../../../../../types/bookImport';
import {
  decisionOf,
  issuesDecisionCounts,
} from '../../../../../utils/bookImport/issueDecisions';
import { issuesCountLabel } from '../../../../../utils/bookImport/labels';

const SEVERITY_LABELS: Record<ImportIssueSeverity, string> = {
  logic: 'логика',
  continuity: 'нестыковка',
  fact: 'факт',
  style: 'стиль',
};

/** Пара переключателей решения: заметное состояние, `aria-pressed` у обоих. */
const DecisionButtons: React.FC<{
  decision: ImportIssueDecision;
  onDecide: (decision: ImportIssueDecision) => void;
}> = ({ decision, onDecide }) => (
  <span className="flex shrink-0 items-center gap-1" role="group" aria-label="Решение по замечанию">
    <button
      type="button"
      aria-pressed={decision === 'book'}
      data-testid="book-import-issue-to-book"
      onClick={() => onDecide('book')}
      className={cn(
        'rounded-lg border px-2 py-1 text-2xs font-semibold transition-colors',
        decision === 'book'
          ? 'border-primary/40 bg-primary/10 text-primary'
          : 'border-zinc-200 text-muted-foreground hover:border-primary/30 hover:text-primary dark:border-zinc-800'
      )}
    >
      В книгу
    </button>
    <button
      type="button"
      aria-pressed={decision === 'ignored'}
      data-testid="book-import-issue-ignore"
      onClick={() => onDecide('ignored')}
      className={cn(
        'rounded-lg border px-2 py-1 text-2xs font-semibold transition-colors',
        decision === 'ignored'
          ? 'border-zinc-400 bg-zinc-200/70 text-zinc-700 dark:border-zinc-600 dark:bg-zinc-700/60 dark:text-zinc-200'
          : 'border-zinc-200 text-muted-foreground hover:border-zinc-300 hover:text-zinc-700 dark:border-zinc-800 dark:hover:text-zinc-200'
      )}
    >
      Игнорировать
    </button>
  </span>
);

/** Одна строка замечания: глава, тип, цитата, правка и решение. */
export const IssueRow: React.FC<{
  issue: ImportIssue;
  decision?: ImportIssueDecision;
  onDecide?: (decision: ImportIssueDecision) => void;
}> = ({ issue, decision = 'book', onDecide }) => (
  <li
    data-testid="book-import-issue"
    data-decision={decision}
    className={cn(
      'space-y-1 rounded-xl border border-zinc-200 bg-white/70 px-2.5 py-2 text-2xs transition-opacity dark:border-zinc-800 dark:bg-zinc-900/40',
      // Игнорированное остаётся видимым — решение видно и его можно отменить.
      decision === 'ignored' && 'opacity-60'
    )}
  >
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="font-semibold text-zinc-700 dark:text-zinc-200">
        Глава {issue.chapterNumber}
      </span>
      <span className="rounded-full bg-warning/10 px-1.5 py-0.5 font-semibold text-warning">
        {SEVERITY_LABELS[issue.severity]}
      </span>
      {onDecide && (
        <span className="ml-auto">
          <DecisionButtons decision={decision} onDecide={onDecide} />
        </span>
      )}
      {!onDecide && decision === 'ignored' && (
        <span className="ml-auto rounded-full bg-zinc-200 px-1.5 py-0.5 font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
          игнорируется
        </span>
      )}
    </div>
    <p className="text-zinc-700 dark:text-zinc-200">{issue.issue}</p>
    {issue.quote && (
      <p className="border-l-2 border-zinc-300 pl-2 italic text-muted-foreground dark:border-zinc-700">
        «{issue.quote}»
      </p>
    )}
    {issue.suggestion && (
      <p className="text-zinc-600 dark:text-zinc-300">
        <span className="font-semibold">Правка: </span>
        {issue.suggestion}
      </p>
    )}
  </li>
);

interface AnalysisIssuesProps {
  issues: ImportIssue[];
  /** Канал без ИИ: честно говорим, что логику никто не смотрел. */
  heuristic?: boolean;
  decisions: Record<string, ImportIssueDecision>;
  onDecide: (issue: ImportIssue, decision: ImportIssueDecision) => void;
}

/** Сворачиваемая секция замечаний под полем ответа. */
export const AnalysisIssues: React.FC<AnalysisIssuesProps> = ({
  issues,
  heuristic,
  decisions,
  onDecide,
}) => {
  const counts = issuesDecisionCounts(issues, decisions);
  return (
    <CollapsibleSection
      appearance="block"
      defaultOpen={issues.length > 0}
      header={
        <span className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
          {issues.length > 0
            ? `Замечания по набору (${issues.length}) · в книгу: ${counts.toBook}`
            : 'Замечания по набору'}
        </span>
      }
    >
      {issues.length === 0 ? (
        <p className="text-2xs text-muted-foreground" data-testid="book-import-issues-empty">
          {heuristic
            ? 'Текст на логику не проверялся: оффлайн-канал не читает смысл. Замечания появятся, если разбирать набор через модель.'
            : 'Замечаний к этому набору нет.'}
        </p>
      ) : (
        <ul className="space-y-1.5" data-testid="book-import-issues">
          {issues.map((issue, index) => (
            <IssueRow
              key={`${issue.chapterNumber}-${index}`}
              issue={issue}
              decision={decisionOf(decisions, issue)}
              onDecide={decision => onDecide(issue, decision)}
            />
          ))}
        </ul>
      )}
    </CollapsibleSection>
  );
};

/** Сводка замечаний на шаге «Результат»: что найдено и что уйдёт в книгу. */
export const IssuesSummary: React.FC<{
  issues: ImportIssue[];
  heuristic?: boolean;
  decisions: Record<string, ImportIssueDecision>;
  onDecide: (issue: ImportIssue, decision: ImportIssueDecision) => void;
}> = ({ issues, heuristic, decisions, onDecide }) => {
  const counts = issuesDecisionCounts(issues, decisions);
  return (
    <section className="space-y-2" data-testid="book-import-issues-summary">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
          {issues.length > 0
            ? `Замечания аналитика: ${issuesCountLabel(issues.length)}`
            : 'Замечания аналитика'}
        </span>
        <span className="text-2xs text-muted-foreground">
          Импорт текст не правит — правки применяете вы.
        </span>
      </div>
      {issues.length === 0 ? (
        <p className="text-2xs text-muted-foreground" data-testid="book-import-issues-empty">
          {heuristic
            ? 'Текст на логику не проверялся: канал «без ИИ» не читает смысл.'
            : 'Замечаний нет.'}
        </p>
      ) : (
        <>
          <p className="text-2xs font-semibold text-primary" data-testid="book-import-issues-to-book">
            уйдут в книгу: {counts.toBook} из {counts.total}
          </p>
          <ul className="space-y-1.5">
            {issues.map((issue, index) => (
              <IssueRow
                key={`${issue.chapterNumber}-${index}`}
                issue={issue}
                decision={decisionOf(decisions, issue)}
                onDecide={decision => onDecide(issue, decision)}
              />
            ))}
          </ul>
        </>
      )}
      {/* Единственное место, где автор узнаёт, что отчёт не пропадёт после
          закрытия мастера: при записи книги замечания становятся заметками глав. */}
      {issues.length > 0 && (
        <p className="text-2xs text-muted-foreground" data-testid="book-import-issues-delivery">
          Принятые замечания уедут в книгу заметками к главам — примените их кнопкой
          «Переписать по замечаниям». Игнорированные останутся только в этом разборе.
        </p>
      )}
    </section>
  );
};
