import React from 'react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../ui/sheet';
import { WorkspaceSidebar, type WorkspaceSidebarView } from '../workspace/WorkspaceSidebar';
import { AppErrorBoundary } from './AppErrorBoundary';
import { SHEET_PANEL_WIDTH } from '../workspace/workspaceChrome';
import { cn } from '@/lib/utils';

export interface MobilePanelsProps {
  /** Лист общей панели: «Главы», «Мир» или кнопка шапки. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  showSidebar: boolean;
  /** Активный раздел панели — общий с десктопной колонкой. */
  view: WorkspaceSidebarView;
  onViewChange: (view: WorkspaceSidebarView) => void;
  /** Телефонная плотность: лист занимает почти весь экран. */
  compact: boolean;
}

/**
 * Выдвижная общая панель для узких экранов.
 *
 * Раньше это были два листа — «Структура книги» слева и «Контекст главы» справа
 * (на телефоне — снизу). Теперь раздел один: тот же `WorkspaceSidebar`, что и в
 * колонке, с рейлом «Главы / Замысел / Правки / План / Идеи / Арки». Кнопки
 * «Главы» и «Мир» внизу открывают его на нужном разделе, а не разные панели.
 */
export const MobilePanels: React.FC<MobilePanelsProps> = ({
  open,
  onOpenChange,
  showSidebar,
  view,
  onViewChange,
  compact,
}) => (
  <Sheet open={showSidebar && open} onOpenChange={onOpenChange}>
    {/* Крестик листа выключен: закрытие живёт в шапке панели, рядом с «＋». */}
    <SheetContent
      side="left"
      hideClose
      className={cn(SHEET_PANEL_WIDTH, compact ? 'w-[96vw]' : '', 'border-r p-0')}
    >
      <SheetTitle className="sr-only">Структура и контекст главы</SheetTitle>
      <SheetDescription className="sr-only">
        Главы книги, замысел, замечания, план с точкой зрения, идеи и арки
      </SheetDescription>
      <AppErrorBoundary variant="panel" scope="layout.context-drawer">
        <WorkspaceSidebar
          view={view}
          onViewChange={onViewChange}
          onClose={() => onOpenChange(false)}
          onNavigate={() => onOpenChange(false)}
        />
      </AppErrorBoundary>
    </SheetContent>
  </Sheet>
);
