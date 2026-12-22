import React from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { SEVERITY_LABELS } from '../../utils/bookIssue';
import { emitAppCommand } from '../../utils/commandBus';
import { setChapterNotifyMuted } from '../../utils/issueNotify';
import { showActionToast } from '../../utils/toast';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { cn } from '@/lib/utils';
import { STRIP_CHIP, TOUCH_CHIP } from './workspaceChrome';
import type { IssueNotifications } from './useIssueNotifications';

/**
 * Бейдж причин: называет причину открытой главы, а не «N причин по книге».
 *
 * ```
 * ⚠ Глава 3: текст есть, плана нет · +2 →                    ✕
 * ```
 *
 * Клик по подписи — прежний deep-link в реестр причин; `✕` — тот же тумблер, что
 * пункт «Не уведомлять о причинах этой главы» в меню «…»: одно состояние, два
 * входа. Тумблер гасит только причины — прогресс прогона и «Стоп» в полосе
 * работают как раньше. `✕` оставляет тост с действием «Вернуть»: скрытие для
 * главы больше не тупик, отказ от него не требует поиска пункта в меню.
 *
 * Высота — общая метрика полосы (`STRIP_CHIP`, 28px): бейдж не выбивается из
 * линии прогресса прогона и чипса занятости.
 *
 * Сам сбор причин — в `useIssueNotifications.ts`: чип его только рисует.
 */
export const IssueNotifyChip: React.FC<{
  state: IssueNotifications;
  chapterId: string;
}> = ({ state, chapterId }) => {
  const { visible } = state;
  if (visible.length === 0) return null;

  const top = visible[0];
  const rest = visible.length - 1;

  return (
    <div
      className={cn(
        'flex min-w-0 shrink gap-0.5 border border-warning/25 bg-warning/10 pl-2 pr-1 text-2xs font-semibold text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning',
        STRIP_CHIP,
        TOUCH_CHIP
      )}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            data-testid="workspace-issues-badge"
            aria-label="Открыть причины уведомлений"
            // Причины открываются диалогом здесь же: переход в другой раздел
            // уводил бы автора из текста.
            onClick={() => emitAppCommand({ type: 'open-book-issues' })}
            className="flex h-5 min-w-0 items-center gap-1 text-left leading-none"
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 truncate">{top.title}</span>
            {rest > 0 && <span className="shrink-0 tabular-nums">· +{rest}</span>}
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="max-w-[300px] text-xs leading-relaxed">
          <ul className="space-y-0.5">
            {visible.slice(0, 3).map((issue, index) => (
              <li key={`${issue.code}:${issue.chapterNumber ?? 0}:${index}`}>
                <span className="font-semibold">{SEVERITY_LABELS[issue.severity]}:</span>{' '}
                {issue.title}
              </li>
            ))}
          </ul>
          <span className="mt-1 block text-2xs opacity-80">Нажмите — откроются причины уведомлений.</span>
        </TooltipContent>
      </Tooltip>

      <button
        type="button"
        onClick={() => {
          setChapterNotifyMuted(chapterId, true);
          showActionToast('Скрыто для главы', {
            actionLabel: 'Вернуть',
            description: 'Предупреждения этой главы снова появятся в рабочей зоне.',
            onAction: () => setChapterNotifyMuted(chapterId, false),
          });
        }}
        aria-label="Скрыть предупреждения для этой главы"
        data-testid="issue-notify-dismiss"
        className="flex h-5 w-5 shrink-0 items-center justify-center self-center rounded-md text-warning/80 transition-colors hover:bg-warning/20 hover:text-warning dark:text-warning/80"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
};
