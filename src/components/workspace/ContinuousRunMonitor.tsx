import React from 'react';
import { FastForward, Square, X } from 'lucide-react';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { RunMonitorContent, type RunTab } from './RunMonitorContent';
import { RunMonitorHeader } from './RunMonitorHeader';
import { RunDigestBanner } from './RunDigestBanner';
import { RunNotifyToggle } from './RunNotifyToggle';
import type { Book } from '../../types/book';
import type { ContinuousGenerationController } from '../../hooks/useContinuousGeneration';
import type { RunDigest } from '../../hooks/useRunDigest';

/**
 * Окно прогона — большое окно, а не док поверх текста.
 *
 * Каркас тот же, что у мастера настройки: своя шапка, прокручиваемое тело,
 * подвал с действиями прогона. Тело одно на все входы (`RunMonitorContent`),
 * поэтому содержимое не расходится между полосой, HUD и окном. Полоса `h-12` —
 * это свёрнутое состояние того же окна (`RunDock`), а не второе место монитора.
 *
 * «Свернуть» живёт в шапке, рядом с системным крестиком: в подвале остаются
 * только действия над прогоном («Стоп», «Без подтверждений», «Закрыть прогон»),
 * и одной и той же кнопки в окне нет дважды.
 *
 * Высота `min(90vh, 900px)`, а не `100vh`: окно почти на весь экран, но строка
 * редактора над ним остаётся видимой.
 */
export const ContinuousRunMonitor: React.FC<{
  continuous: ContinuousGenerationController;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  book: Book | null;
  /** Ключ провайдера: без него канал «API» деградирует во внешний чат. */
  hasKey: boolean;
  tab: RunTab;
  onTabChange: (tab: RunTab) => void;
  /** Сводка «пока вас не было» — первой строкой тела. */
  digest: RunDigest | null;
  onDismissDigest: () => void;
  /** «Спланировать финал» открывает существующий `FinaleDialog`. */
  onOpenFinale: () => void;
  /** «Открыть чат этапа» открывает существующий диалог внешнего этапа. */
  onOpenExternal: () => void;
  onOpenChapterInEditor: (chapterNumber: number) => void;
}> = ({
  continuous,
  open,
  onOpenChange,
  book,
  hasKey,
  tab,
  onTabChange,
  digest,
  onDismissDigest,
  onOpenFinale,
  onOpenExternal,
  onOpenChapterInEditor,
}) => {
  const { isRunning, awaitingContinue } = continuous;

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="4xl"
      padded={false}
      // Встроенный крестик выключен: закрытие окна — «Свернуть» в шапке
      // (`RunMonitorHeader`). Два крестика в одной точке = два входа к одному
      // действию.
      hideClose
      testId="continuous-run-monitor"
      contentClassName="h-[min(90vh,900px)]"
      bodyClassName="flex min-h-0 flex-col gap-2.5 overflow-hidden p-4"
      header={
        <RunMonitorHeader
          title={`Прогон книги: «${book?.title?.trim() || 'без названия'}»`}
          onCollapse={() => onOpenChange(false)}
        />
      }
      footer={
        <div className="flex flex-wrap items-center gap-2 sm:mr-auto">
          {isRunning ? (
            <Button
              size="sm"
              variant="outline"
              className="h-8 rounded-xl text-2xs"
              onClick={() => continuous.stop()}
            >
              <Square className="h-3.5 w-3.5" />
              Стоп
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              className="h-8 gap-1.5 rounded-xl text-2xs"
              onClick={continuous.closeRun}
              aria-label="Закрыть прогон"
              data-testid="run-monitor-close"
            >
              <X className="h-3.5 w-3.5" />
              Закрыть прогон
            </Button>
          )}
          {isRunning && awaitingContinue && (
            <Button
              size="sm"
              variant="outline"
              className="h-8 rounded-xl text-2xs"
              onClick={() => continuous.continueRun(true)}
            >
              <FastForward className="h-3.5 w-3.5" />
              Без подтверждений
            </Button>
          )}
        </div>
      }
    >
      {digest && <RunDigestBanner digest={digest} onDismiss={onDismissDigest} />}
      <RunNotifyToggle className="flex shrink-0 flex-wrap items-center justify-end gap-x-3 gap-y-1" />

      <div data-variant="dialog" className="flex min-h-0 flex-1 flex-col">
        <RunMonitorContent
          continuous={continuous}
          book={book}
          hasKey={hasKey}
          tab={tab}
          onTabChange={onTabChange}
          onOpenFinale={onOpenFinale}
          onOpenExternal={onOpenExternal}
          onOpenChapterInEditor={onOpenChapterInEditor}
        />
      </div>
    </ModalShell>
  );
};
