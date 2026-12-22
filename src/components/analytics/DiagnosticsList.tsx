import React, { useState } from 'react';
import { AlertTriangle, ArrowRight, Info, Lightbulb } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  CERTAINTY_LABELS,
  SEVERITY_LABELS,
  isIssueIgnored,
  issueKey,
  type BookIssue,
  type IssueAction,
  type IssueGroup,
  type IssueSeverity,
} from '../../utils/bookIssue';
import { countLabel } from '../../utils/pluralize';
import { PANEL, CARD_TITLE, CARD_HINT, severityTone } from './analyticsFormat';
import { runIssueAction } from './diagnosticsUtils';

const SEVERITY_ICON: Record<IssueSeverity, React.ComponentType<{ className?: string }>> = {
  critical: AlertTriangle,
  warning: AlertTriangle,
  info: Info,
};

const IssueRow: React.FC<{
  issue: BookIssue;
  onAction?: (action: IssueAction) => void;
  ignored?: boolean;
  onIgnore?: (key: string) => void;
  onRestore?: (key: string) => void;
}> = ({ issue, onAction, ignored = false, onIgnore, onRestore }) => {
  const Icon = SEVERITY_ICON[issue.severity];
  const tone = severityTone(issue.severity);
  return (
    <li
      className={cn(
        'flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-start sm:gap-3',
        // Игнорированная причина видна, но приглушена: решение обратимо.
        ignored && 'opacity-60'
      )}
      data-issue-code={issue.code}
      data-ignored={ignored ? 'true' : undefined}
    >
      <span className={cn('mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg', tone.surface, tone.text)}>
        <Icon className="h-3.5 w-3.5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={cn('text-2xs font-bold uppercase tracking-wide', tone.text)}>
            {SEVERITY_LABELS[issue.severity]}
          </span>
          <span className="rounded-md bg-zinc-100 px-1.5 py-0.5 text-2xs font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
            {CERTAINTY_LABELS[issue.certainty]}
          </span>
          {issue.systemic && (
            <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-2xs font-semibold text-primary dark:bg-primary/15 dark:text-primary">
              в большинстве глав
            </span>
          )}
        </div>
        <p className="mt-1 text-xs leading-snug text-zinc-800 dark:text-zinc-200">{issue.title}</p>
        {issue.detail && <p className={cn('mt-1', CARD_HINT)}>{issue.detail}</p>}
      </div>
      <span className="flex shrink-0 flex-wrap items-center gap-1 self-start sm:flex-col sm:items-end">
        {issue.action && (
          <button
            type="button"
            onClick={() => {
              // Переход всегда один и тот же (`runIssueAction`); хозяин списка лишь
              // узнаёт о нём — диалог закрывается, раздел остаётся открытым.
              runIssueAction(issue.action as IssueAction);
              onAction?.(issue.action as IssueAction);
            }}
            className="flex items-center gap-1 rounded-lg border border-zinc-200 px-2 py-1 text-2xs font-semibold text-primary hover:border-primary/40 dark:border-zinc-800 dark:text-primary"
          >
            {issue.action.label}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}
        {/* Игнор — решение автора, а не «удаление»: причина остаётся в книге и
            возвращается тем же переключателем. Без колбэков («Аналитика») кнопки
            просто не рисуются — список остаётся «только рисовать». */}
        {onRestore && ignored && (
          <button
            type="button"
            data-testid="book-issue-restore"
            onClick={() => onRestore(issueKey(issue))}
            className="rounded-lg border border-zinc-200 px-2 py-1 text-2xs font-semibold text-muted-foreground hover:border-primary/40 hover:text-primary dark:border-zinc-800"
          >
            Вернуть
          </button>
        )}
        {onIgnore && !ignored && (
          <button
            type="button"
            data-testid="book-issue-ignore"
            onClick={() => onIgnore(issueKey(issue))}
            className="rounded-lg border border-zinc-200 px-2 py-1 text-2xs font-semibold text-muted-foreground hover:border-zinc-300 hover:text-zinc-700 dark:border-zinc-800 dark:hover:text-zinc-200"
          >
            Игнорировать
          </button>
        )}
      </span>
    </li>
  );
};

const Group: React.FC<{
  group: IssueGroup;
  onAction?: (action: IssueAction) => void;
  ignoredKeys?: string[];
  onIgnore?: (key: string) => void;
  onRestore?: (key: string) => void;
}> = ({ group, onAction, ignoredKeys, onIgnore, onRestore }) => (
  <details open className="rounded-xl border border-zinc-200/80 dark:border-zinc-800">
    <summary className="cursor-pointer px-3 py-2 text-2xs font-bold uppercase tracking-wide text-muted-foreground dark:text-muted-foreground">
      {group.label} · {countLabel(group.issues.length, ['причина', 'причины', 'причин'])}
    </summary>
    <ul
      role="list"
      className="divide-y divide-zinc-200/70 border-t border-zinc-200/70 px-1 pb-1 dark:divide-zinc-800 dark:border-zinc-800"
    >
      {group.issues.map(issue => (
        <IssueRow
          key={issueKey(issue)}
          issue={issue}
          onAction={onAction}
          ignored={isIssueIgnored(issue, ignoredKeys)}
          onIgnore={onIgnore}
          onRestore={onRestore}
        />
      ))}
    </ul>
  </details>
);

/**
 * Реестр причин по слоям: замысел → структура → промпт/модель → канон → стиль →
 * объём → техника. Работу «Советов писателю» выполняет именно он: причины
 * приходят из данных и ведут в лечение.
 *
 * `bare` — тот же список без карточки и заголовка: его показывает диалог
 * «Причины уведомлений» (`BookIssuesDialog`), где заголовок уже даёт шапка модала.
 */
export const DiagnosticsList: React.FC<{
  groups: IssueGroup[];
  written: number;
  /** Действие выполнено: хозяин списка закрывает диалог. */
  onAction?: (action: IssueAction) => void;
  bare?: boolean;
  /**
   * Ключи игнорированных причин — из книги (`Book.ignoredIssueKeys`). Список
   * только читает их: где хранить и как фильтровать остальное, решают хозяева.
   */
  ignoredKeys?: string[];
  /** Игнорировать причину: без колбэка кнопки нет (в «Аналитике» причины скрыты). */
  onIgnore?: (key: string) => void;
  /** Вернуть игнорированную причину. */
  onRestore?: (key: string) => void;
  /** Показать игнорированные (приглушённо) — переключатель хозяина списка. */
  showIgnored?: boolean;
}> = ({
  groups,
  written,
  onAction,
  bare = false,
  ignoredKeys,
  onIgnore,
  onRestore,
  showIgnored = false,
}) => {
  const [showInfo, setShowInfo] = useState(false);
  const infoCount = groups.reduce(
    (sum, group) => sum + group.issues.filter(issue => issue.severity === 'info').length,
    0
  );
  const visible = groups
    .map(group => ({
      ...group,
      issues: group.issues.filter(
        issue =>
          (showInfo || issue.severity !== 'info') &&
          (showIgnored || !isIssueIgnored(issue, ignoredKeys))
      ),
    }))
    .filter(group => group.issues.length > 0);

  return (
    <section
      id={bare ? undefined : 'analytics-diagnostics'}
      data-testid={bare ? 'book-issues-list' : 'analytics-diagnostics'}
      className={cn(!bare && 'scroll-mt-4', !bare && PANEL, !bare && 'p-5')}
      aria-labelledby={bare ? undefined : 'analytics-diagnostics-title'}
    >
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        {!bare && (
          <h2 id="analytics-diagnostics-title" className={CARD_TITLE}>
            Причины уведомлений
          </h2>
        )}
        <span className={CARD_HINT}>
          {written < 3
            ? 'мало данных для выводов по всей книге'
            : '«в большинстве глав» — 60% глав и чаще'}
        </span>
      </div>

      {visible.length === 0 ? (
      <div className="rounded-xl bg-zinc-50 px-4 py-6 text-center dark:bg-zinc-800/40">
          <Lightbulb className="mx-auto h-4 w-4 text-success dark:text-success" />
          <p className="mt-2 text-xs text-muted-foreground">
            {written === 0
              ? 'Причин нет: ни одна глава ещё не пройдена целиком.'
              : 'Причин не найдено — критерии в норме.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {visible.map(group => (
            <Group
              key={group.layer}
              group={group}
              onAction={onAction}
              ignoredKeys={ignoredKeys}
              onIgnore={onIgnore}
              onRestore={onRestore}
            />
          ))}
        </div>
      )}

      {infoCount > 0 && (
        <button
          type="button"
          onClick={() => setShowInfo(value => !value)}
          className="mt-3 rounded-lg border border-zinc-200 px-2.5 py-1 text-2xs font-semibold text-zinc-600 hover:text-primary dark:border-zinc-800 dark:text-zinc-300"
        >
          {showInfo
            ? 'Скрыть подсказки'
            : `Ещё ${countLabel(infoCount, ['подсказка', 'подсказки', 'подсказок'])}`}
        </button>
      )}
    </section>
  );
};
