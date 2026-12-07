import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { RunDock } from './RunDock';
import { WORKSPACE_DOCK_SLOT_ID } from './workspaceChrome';
import { ZenRunHud } from './ZenRunHud';
import { resolveRunPauseAction } from './runPauseAction';
import { ContinuousRunMonitor } from './ContinuousRunMonitor';
import { useRunTokenLimit } from '../../hooks/useRunTokenLimit';
import type { RunMonitorUi } from './useRunMonitor';
import type { RunTab } from './RunMonitorContent';
import type { Book } from '../../types/book';
import type { ContinuousGenerationController } from '../../hooks/useContinuousGeneration';
import type { RunDigest } from '../../hooks/useRunDigest';

/**
 * Три входа к одному прогону: полоса, окно и HUD в режиме фокусировки.
 *
 * Собраны в один компонент, потому что это одно состояние (`useRunMonitor`) и
 * один факт: разложенные по странице `RunDock`, `ContinuousRunMonitor` и
 * `ZenRunHud` каждый тянул свои пропсы, и рабочая зона росла от чужой сквозной
 * передачи параметров.
 *
 * В zen-режиме полосы нет — её место занимает капсула HUD (слой 60), и её клик
 * открывает то же окно, что и полоса.
 *
 * **Полоса — под тремя колонками, а не внутри центра.** Раньше `RunDock` жил
 * последним блоком центральной колонки, и её низ оказывался на 48px ниже, чем у
 * дерева глав и контекста: сквозная нижняя линия ломалась. Слот
 * `#workspace-dock-slot` объявляет `Index` (он владеет раскладкой), а состояние
 * прогона остаётся здесь: поднимать `useContinuousGeneration` в страницу нельзя —
 * второй экземпляр означал бы второй прогон. Слота нет — рисуем на месте, без
 * поломки раскладки.
 */
export const RunSurfaces: React.FC<{
  continuous: ContinuousGenerationController;
  book: Book;
  hasKey: boolean;
  monitor: RunMonitorUi;
  zenMode: boolean;
  /** Подпись паузы: одна на полосу, HUD и заголовок вкладки. */
  pauseLabel: string | null;
  digest: RunDigest | null;
  onDismissDigest: () => void;
  onOpenFinale: () => void;
  onOpenExternal: () => void;
  onOpenChapterInEditor: (chapterNumber: number) => void;
}> = ({
  continuous,
  book,
  hasKey,
  monitor,
  zenMode,
  pauseLabel,
  digest,
  onDismissDigest,
  onOpenFinale,
  onOpenExternal,
  onOpenChapterInEditor,
}) => {
  // Слот ищется после монтирования: он объявлен страницей, а не этим компонентом.
  // Зависимость от `zenMode` не для красоты: в фокусе слот размонтируется, и
  // после выхода из него страница создаёт **новый** узел. Портал в старый
  // (уже отвязанный) узел не виден — полоса прогона молча исчезала.
  const [dockSlot, setDockSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setDockSlot(document.getElementById(WORKSPACE_DOCK_SLOT_ID));
  }, [zenMode]);

  // Жёсткий лимит токенов проверяется здесь, а не в доке: в zen-режиме полосы
  // нет, и прогон не должен остаться без сторожа из-за скрытого интерфейса.
  useRunTokenLimit(continuous);

  // Прогон закрыт — окон прогона нет: они живут вместе с ним.
  if (!continuous.isRunning && !continuous.progress) return null;

  const openMonitor = (tab?: RunTab) => monitor.expand(tab);

  const dock = (
    <RunDock
      continuous={continuous}
      onOpenMonitor={openMonitor}
      onOpenFinale={onOpenFinale}
      onOpenExternal={onOpenExternal}
    />
  );

  return (
    <>
      {zenMode ? (
        <ZenRunHud
          progress={continuous.progress}
          isRunning={continuous.isRunning}
          pauseLabel={pauseLabel}
          pauseAction={resolveRunPauseAction({
            continuous,
            onOpenMonitor: () => openMonitor(),
            onOpenFinale,
            onOpenExternal,
          })}
          onStop={continuous.stop}
          onExpand={() => openMonitor()}
          onClose={continuous.closeRun}
        />
      ) : dockSlot ? (
        createPortal(dock, dockSlot)
      ) : (
        dock
      )}

      <ContinuousRunMonitor
        continuous={continuous}
        open={monitor.open}
        onOpenChange={monitor.setOpen}
        book={book}
        hasKey={hasKey}
        tab={monitor.tab}
        onTabChange={monitor.setTab}
        digest={digest}
        onDismissDigest={onDismissDigest}
        onOpenFinale={onOpenFinale}
        onOpenExternal={onOpenExternal}
        onOpenChapterInEditor={onOpenChapterInEditor}
      />
    </>
  );
};
