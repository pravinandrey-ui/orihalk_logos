// icon-allow-file: стрелка перехода повторяется в трёх разных действиях пульта (акт, линия, глава) — один смысл перехода
import React, { useMemo } from 'react';
import { ARROW_RIGHT, CONTINUITY, WARNING } from '../icons/semantics';
import { cn } from '@/lib/utils';
import type { Book } from '../../types/book';
import { buildEditorialCockpit } from '../../utils/storyContractCockpit';
import { emitAppCommand } from '../../utils/commandBus';
import { PANEL, CARD_TITLE, CARD_HINT, severityTone } from './analyticsFormat';

const SEVERITY_LABEL = {
  critical: 'Критично',
  warning: 'Внимание',
  info: 'Подсказка',
} as const;

function goToChapter(chapterId: string): void {
  emitAppCommand({ type: 'switch-chapter', chapterId });
}

/**
 * «Редакторский пульт» — минимальный Editorial Cockpit: карта актов, карта
 * сюжетных линий с обязательствами и сводка проблем с переходом к главе.
 *
 * Компонент только читает книгу: все проверки детерминированные и уже живут в
 * `storyContractCockpit`, а кнопки отправляют команду перехода в рабочую зону.
 */
export const EditorialCockpitCard: React.FC<{ book: Book }> = ({ book }) => {
  const cockpit = useMemo(() => buildEditorialCockpit(book), [book]);
  const { acts, lines, chapters, issues, summary } = cockpit;
  const openLines = lines.filter(line => line.open);
  const problemChapters = chapters
    .filter(chapter => chapter.issues.length > 0)
    .sort((left, right) => right.issues.length - left.issues.length)
    .slice(0, 8);

  return (
    <section
      data-testid="analytics-editorial-cockpit"
      className={cn(PANEL, 'space-y-4 p-5')}
      aria-labelledby="analytics-editorial-cockpit-title"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="analytics-editorial-cockpit-title"
          className={cn(CARD_TITLE, 'flex items-center gap-2')}
        >
          <CONTINUITY className="h-4 w-4 text-primary" />
          Редакторский пульт
        </h2>
        <span
          data-testid="editorial-cockpit-summary"
          className="text-2xs tabular-nums text-muted-foreground"
        >
          Написано {summary.written} из {summary.chapters} глав · {summary.progressPercent}% · линии:{' '}
          {openLines.length} откр. · замечания: {issues.length} (критичных {summary.criticalIssues})
        </span>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <div data-testid="editorial-cockpit-acts" className="space-y-1.5">
          <div className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
            Карта актов
          </div>
          {acts.length === 0 ? (
            <p className={CARD_HINT}>В книге пока нет глав — карта актов появится после структуры.</p>
          ) : (
            <ul role="list" className="space-y-1">
              {acts.map(act => (
                <li
                  key={`${act.number}:${act.fromChapter}`}
                  className="rounded-xl border border-zinc-200/70 bg-zinc-50/60 p-2 text-2xs dark:border-zinc-800 dark:bg-zinc-900/40"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-1.5">
                    <span className="font-semibold text-zinc-800 dark:text-zinc-100">
                      Акт {act.number}. {act.title}
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      главы {act.fromChapter}–{act.toChapter}
                    </span>
                  </div>
                  {act.purpose && (
                    <p className="mt-0.5 leading-snug text-muted-foreground">{act.purpose}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div data-testid="editorial-cockpit-lines" className="space-y-1.5">
          <div className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
            Карта сюжетных линий
          </div>
          {lines.length === 0 ? (
            <p className={CARD_HINT}>
              Сюжетные линии ещё не заведены в Библии — карта появится после первого обновления мира.
            </p>
          ) : (
            <ul role="list" className="space-y-1">
              {lines.slice(0, 12).map(line => (
                <li
                  key={line.id}
                  className="rounded-xl border border-zinc-200/70 bg-zinc-50/60 p-2 text-2xs dark:border-zinc-800 dark:bg-zinc-900/40"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-semibold text-zinc-800 dark:text-zinc-100">
                      {line.name}
                    </span>
                    <span className="flex flex-wrap items-center gap-1">
                      <span className="rounded-md bg-zinc-100 px-1.5 py-0.5 text-muted-foreground dark:bg-zinc-800">
                        {line.scope === 'series' ? 'серия' : 'книга'}
                      </span>
                      <span className="rounded-md bg-zinc-100 px-1.5 py-0.5 text-muted-foreground dark:bg-zinc-800">
                        {line.open ? 'открыта' : 'закрыта'}
                      </span>
                    </span>
                  </div>
                  {(line.mustAdvance.length > 0 || line.mustReveal.length > 0) && (
                    <p className="mt-1 leading-snug text-muted-foreground">
                      {line.mustAdvance.length > 0 ? `Продвинуть: ${line.mustAdvance.join('; ')}` : ''}
                      {line.mustAdvance.length > 0 && line.mustReveal.length > 0 ? ' · ' : ''}
                      {line.mustReveal.length > 0 ? `Раскрыть: ${line.mustReveal.join('; ')}` : ''}
                    </p>
                  )}
                  <p className="mt-0.5 leading-snug text-muted-foreground">
                    Двигают: {line.advanceChapters.length > 0 ? line.advanceChapters.join(', ') : '—'}
                    {' · '}
                    Закрывают: {line.resolveChapters.length > 0 ? line.resolveChapters.join(', ') : '—'}
                  </p>
                  {line.firstChapterId && (
                    <button
                      type="button"
                      onClick={() => goToChapter(line.firstChapterId!)}
                      data-testid={`editorial-line-open-${line.id}`}
                      className="mt-1 inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2 py-0.5 text-2xs font-semibold text-primary hover:border-primary/40 dark:border-zinc-800"
                    >
                      Открыть главу
                      <ARROW_RIGHT className="h-3 w-3" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div data-testid="editorial-cockpit-issues" className="space-y-1.5">
        <div className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
          Сводка проблем
        </div>
        {issues.length === 0 ? (
          <p className={CARD_HINT}>Проверки не нашли проблем: канон, план и проза в норме.</p>
        ) : (
          <ul role="list" className="space-y-1">
            {issues.slice(0, 8).map((issue, index) => {
              const tone = severityTone(issue.severity);
              return (
                <li
                  key={`${issue.code}:${issue.chapterId ?? 'book'}:${index}`}
                  className="flex flex-col gap-1.5 rounded-xl border border-zinc-200/70 p-2 text-2xs dark:border-zinc-800 sm:flex-row sm:items-center sm:justify-between"
                >
                  <span className="flex min-w-0 items-start gap-1.5">
                    <WARNING className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', tone.text)} />
                    <span className="min-w-0">
                      <span className={cn('font-semibold', tone.text)}>
                        {SEVERITY_LABEL[issue.severity]}
                      </span>{' '}
                      <span className="text-zinc-700 dark:text-zinc-300">{issue.title}</span>
                    </span>
                  </span>
                  {issue.chapterId && (
                    <button
                      type="button"
                      onClick={() => goToChapter(issue.chapterId!)}
                      data-testid={`editorial-issue-open-${issue.chapterNumber ?? index}`}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-zinc-200 px-2 py-0.5 text-2xs font-semibold text-primary hover:border-primary/40 dark:border-zinc-800"
                    >
                      К главе
                      <ARROW_RIGHT className="h-3 w-3" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {problemChapters.length > 0 && (
        <div data-testid="editorial-cockpit-chapters" className="space-y-1.5">
          <div className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
            Главы с замечаниями
          </div>
          <ul role="list" className="space-y-1">
            {problemChapters.map(chapter => (
              <li
                key={chapter.id}
                className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-zinc-200/70 bg-zinc-50/60 p-2 text-2xs dark:border-zinc-800 dark:bg-zinc-900/40"
              >
                <span className="min-w-0">
                  <span className="font-semibold text-zinc-800 dark:text-zinc-100">
                    Глава {chapter.number}. {chapter.title}
                  </span>
                  <span className="ml-1.5 text-muted-foreground">
                    {chapter.actNumber ? `акт ${chapter.actNumber} · ` : ''}
                    {chapter.beat ? `${chapter.beat} · ` : ''}
                    замечаний: {chapter.issues.length}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => goToChapter(chapter.id)}
                  data-testid={`editorial-chapter-open-${chapter.number}`}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-zinc-200 px-2 py-0.5 text-2xs font-semibold text-primary hover:border-primary/40 dark:border-zinc-800"
                >
                  Открыть
                  <ARROW_RIGHT className="h-3 w-3" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
};
