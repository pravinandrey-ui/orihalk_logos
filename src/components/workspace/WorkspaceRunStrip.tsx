import React from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { IssueNotifyChip } from './IssueNotifyChip';
import { useIssueNotifications } from './useIssueNotifications';
import { STRIP_CHIP } from './workspaceChrome';
import { DEBUG } from '../icons/semantics';
import { useDebugProbesStore } from '../../stores/useDebugProbesStore';
import { openDebugProbes } from '../../utils/modelDebug';
import { useInterfaceMode } from '../../hooks/useInterfaceMode';

/**
 * Тонкая полоса под верхней строкой: **факт** «сейчас работает этот агент» и
 * бейдж причин главы.
 *
 * Полоса отвечает за то, чего нет в других местах: имя работающего агента и
 * причины главы. Действие «остановить» живёт **в одном** месте — в плашке
 * активности (`ApiActivityOverlay`, «Прервать»): раньше «Стоп» в этой полосе и
 * «Прервать» в плашке были двумя подписями одного и того же прерывания запроса
 * в одном кадре. Прогресс и пауза прогона — в доке снизу (третий адрес того же
 * факта не нужен).
 *
 * Причины живут в `IssueNotifyChip`: тумблеры главы и книги гасят только их.
 * Ничего не рендерит, когда нечего показывать: полоса не занимает место зря.
 */
export const WorkspaceRunStrip: React.FC<{
  /** Занят одиночный агент (не прогон): имя агента, без кнопки. */
  isBusy: boolean;
  busyAgentName: string | null;
  /** Открытая глава: бейдж причин называет именно её причину. */
  activeChapterId: string | null;
}> = ({ isBusy, busyAgentName, activeChapterId }) => {
  const currentBook = useBookStore(state => state.currentBook);
  const notifications = useIssueNotifications(currentBook, activeChapterId);
  const { showAi } = useInterfaceMode();
  // Пробы отладки живут в сессии и относятся к книге: чужая очередь на этой
  // полосе не показывается.
  const probeCount = useDebugProbesStore(
    state =>
      showAi ? state.probes.filter(probe => probe.bookId === currentBook?.id).length : 0
  );

  if (!isBusy && notifications.visible.length === 0 && probeCount === 0) return null;

  return (
    <div
      data-testid="workspace-run-strip"
      className={cn(
        'flex min-h-9 min-w-0 shrink-0 flex-wrap items-center gap-2 border-b border-zinc-200/80 bg-primary/5 px-3 py-1 text-2xs phone:flex-nowrap phone:overflow-x-auto phone:scrollbar-none dark:border-zinc-800/80 dark:bg-primary/10 sm:px-4'
      )}
    >
      {isBusy && (
        <div
          data-testid="workspace-run-strip-agent"
          className={cn(
            'flex min-w-0 items-center gap-2 bg-primary/10 px-3 text-2xs font-medium text-primary dark:bg-primary/15 dark:text-primary',
            STRIP_CHIP
          )}
        >
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
          <span className="min-w-0 truncate">{busyAgentName || 'работает'}</span>
        </div>
      )}

      {/* Проба отладки — не ошибка и не «работает»: отдельный чипс, который
          ведёт прямо в очередь. Без него проба во время прогона была бы
          невидимой, а «книга не изменилась» выглядело бы поломкой. */}
      {probeCount > 0 && (
        <button
          type="button"
          onClick={openDebugProbes}
          data-testid="workspace-run-strip-debug"
          aria-label={`Отладка: проб в очереди ${probeCount}`}
          className={cn(
            'flex min-w-0 items-center gap-1.5 bg-primary/10 px-2.5 text-2xs font-medium text-primary transition-colors hover:bg-primary/20 dark:bg-primary/15',
            STRIP_CHIP
          )}
        >
          <DEBUG className="h-3 w-3 shrink-0" />
          <span className="min-w-0 truncate">Отладка · {probeCount}</span>
        </button>
      )}

      {/* Причины живут в «Аналитике»: полоса называет причину открытой главы и
          ведёт туда сразу к реестру. Ноль причин или тумблер — бейджа нет. */}
      {activeChapterId && notifications.visible.length > 0 && (
        <IssueNotifyChip state={notifications} chapterId={activeChapterId} />
      )}
    </div>
  );
};
