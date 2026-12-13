import React from 'react';
import { SUMMARY, WARNING } from '../icons/semantics';
import { cn } from '@/lib/utils';
import type { BookProseQualityReport, ProseIssue } from '../../utils/proseQuality';
import { PANEL, CARD_TITLE, CARD_HINT } from './analyticsFormat';

const SEVERITY_TONE: Record<ProseIssue['severity'], string> = {
  P0: 'text-danger dark:text-danger',
  P1: 'text-warning dark:text-warning',
  P2: 'text-muted-foreground',
};

const SEVERITY_ORDER: Record<ProseIssue['severity'], number> = { P0: 0, P1: 1, P2: 2 };

const ISSUE_LABEL: Record<ProseIssue['kind'], string> = {
  'abstract-opening': 'Абстрактное открытие',
  'sensory-overload': 'Сенсорный перегруз',
  'smell-template': 'Шаблон «пахло … и …»',
  'simile-density': 'Плотность сравнений',
  'repeated-ngram': 'Повторы',
  'unexplained-term': 'Термин без опоры',
  'cliche-ending': 'Финал-клише',
  'abstract-sensory': 'Абстракция в сенсорике',
  'appositive-triad': 'Аппозиция-триада',
  'double-qualifier': 'Двойной усилитель',
  'paragraph-simile-overload': 'Сравнения в абзаце',
  'latex-math': 'Формула в тексте',
  'tense-shift': 'Смена времени',
};

function chapterLabel(report: BookProseQualityReport, issue: ProseIssue): string {
  if (!issue.chapterId) return 'По книге';
  const chapter = report.chapters.find(item => item.id === issue.chapterId);
  return chapter?.title?.trim() || 'Глава';
}

/**
 * «Клише и повторы» — детерминированная карточка Q3.
 *
 * Это не оценка критика и не вызов модели: те же симптомы, что уходят в промпт
 * критика, автор видит в аналитике. Поэтому карточка ничего не пишет и не
 * дублирует «Качество по главам»: там оценка судьи, здесь — факт текста.
 */
export const ProseQualityCard: React.FC<{ report: BookProseQualityReport }> = ({ report }) => {
  if (report.chapters.length === 0) {
    return (
      <section
        data-testid="analytics-prose-quality"
        className={cn(PANEL, 'p-5')}
        aria-labelledby="analytics-prose-quality-title"
      >
        <h2 id="analytics-prose-quality-title" className={CARD_TITLE}>
          Клише и повторы
        </h2>
        <p className={cn('mt-1', CARD_HINT)}>
          Напишите главы — здесь появятся повторяющиеся сравнения, сенсорный перегруз и
          финалы-клише. Это проверка текста, а не оценка критика.
        </p>
      </section>
    );
  }

  const issues = [...report.issues].sort(
    (left, right) => SEVERITY_ORDER[left.severity] - SEVERITY_ORDER[right.severity]
  );
  const counts = report.issues.reduce(
    (sum, issue) => ({ ...sum, [issue.severity]: sum[issue.severity] + 1 }),
    { P0: 0, P1: 0, P2: 0 } as Record<ProseIssue['severity'], number>
  );
  const topNgrams = report.metrics.repeatedNgrams.slice(0, 5);

  return (
    <section
      data-testid="analytics-prose-quality"
      className={cn(PANEL, 'space-y-3 p-5')}
      aria-labelledby="analytics-prose-quality-title"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="analytics-prose-quality-title"
          className={cn(CARD_TITLE, 'flex items-center gap-2')}
        >
          <SUMMARY className="h-4 w-4 text-primary" />
          Клише и повторы
        </h2>
        <span className="text-2xs tabular-nums text-muted-foreground">
          P0 — {counts.P0} · P1 — {counts.P1} · P2 — {counts.P2}
        </span>
      </div>

      {issues.length === 0 ? (
        <p className={CARD_HINT}>
          Абстрактных открытий, сенсорного перегруза и финалов-клише не найдено.
        </p>
      ) : (
        <ul role="list" className="space-y-2">
          {issues.slice(0, 6).map((issue, index) => (
            <li
              key={`${issue.kind}:${index}`}
              className="rounded-xl border border-zinc-200/70 p-2.5 text-2xs dark:border-zinc-800"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <WARNING className={cn('h-3.5 w-3.5', SEVERITY_TONE[issue.severity])} />
                <span className={cn('font-bold', SEVERITY_TONE[issue.severity])}>
                  {issue.severity}
                </span>
                <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                  {ISSUE_LABEL[issue.kind]}
                </span>
                <span className="text-muted-foreground">· {chapterLabel(report, issue)}</span>
              </div>
              <p className="mt-1 leading-snug text-zinc-600 dark:text-zinc-400">{issue.message}</p>
              {issue.quote && (
                <p className="mt-1 italic leading-snug text-muted-foreground">
                  «{issue.quote.length > 140 ? `${issue.quote.slice(0, 140)}…` : issue.quote}»
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      {topNgrams.length > 0 && (
        <div>
          <div className="mb-1 text-2xs font-semibold text-muted-foreground">
            Частые повторы
          </div>
          <ul role="list" className="flex flex-wrap gap-1.5">
            {topNgrams.map(item => (
              <li
                key={item.text}
                className="rounded-lg border border-zinc-200/70 bg-zinc-50 px-2 py-0.5 text-2xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-300"
              >
                «{item.text}» ×{item.count}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
};
