import React from 'react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../ui/sheet';
import { ChapterTreeSidebar } from '../workspace/ChapterTreeSidebar';
import { ContextPanel } from '../workspace/ContextPanel';
import { AppErrorBoundary } from './AppErrorBoundary';
import { emitAppCommand } from '../../utils/commandBus';
import { SHEET_BOTTOM_HEIGHT, SHEET_PANEL_WIDTH } from '../workspace/workspaceChrome';
import { cn } from '@/lib/utils';

export interface MobilePanelsProps {
  /** Лист «Структура книги»: на телефоне — вкладка «Главы», на планшете — «☰». */
  chaptersOpen: boolean;
  onChaptersOpenChange: (open: boolean) => void;
  showChapters: boolean;
  /** Лист «Контекст главы»: на телефоне — вкладка «Мир». */
  contextOpen: boolean;
  onContextOpenChange: (open: boolean) => void;
  showContext: boolean;
  /**
   * Телефонная плотность: контекст приезжает снизу (как лист), на планшете
   * остаётся прежняя выдвижная панель справа — слой ≥768px не меняется.
   */
  compact: boolean;
}

/**
 * Выдвижные панели для узких экранов.
 *
 * Вынесены из `Index.tsx` отдельным файлом: страница уже у порога бюджета
 * 400 строк, а это самостоятельный шов — «панели, которые на десктопе стоят
 * колонками, а на телефоне приезжают листами». `Sheet` наследует Radix Dialog,
 * поэтому заголовок и описание нужны для скринридеров.
 */
export const MobilePanels: React.FC<MobilePanelsProps> = ({
  chaptersOpen,
  onChaptersOpenChange,
  showChapters,
  contextOpen,
  onContextOpenChange,
  showContext,
  compact,
}) => (
  <>
    <Sheet open={showChapters && chaptersOpen} onOpenChange={onChaptersOpenChange}>
      {/* Крестик листа выключен: закрытие живёт в шапке дерева, рядом с «＋». */}
      {/* Ширина листа — общий токен: у обеих панелей она одна, иначе одна
          панель имеет 3–4 разные ширины в разных состояниях. */}
      <SheetContent side="left" hideClose className={cn(SHEET_PANEL_WIDTH, 'border-r p-0')}>
        <SheetTitle className="sr-only">Структура книги</SheetTitle>
        <SheetDescription className="sr-only">
          Список глав книги и переход к нужной главе
        </SheetDescription>
        <ChapterTreeSidebar
          onNavigate={() => onChaptersOpenChange(false)}
          onClose={() => onChaptersOpenChange(false)}
        />
      </SheetContent>
    </Sheet>

    <Sheet open={showContext && contextOpen} onOpenChange={onContextOpenChange}>
      <SheetContent
        side={compact ? 'bottom' : 'right'}
        // Крестик листа выключен: у панели контекста своя кнопка закрытия в ряду
        // шапки (там же, где табы). Два «✕» в одной точке `right-4 top-4`
        // физически перекрывались — ровно тот же баг, что был у дерева глав.
        hideClose
        className={cn(
          compact
            ? // Высота задана явно: панель внутри `h-full`, и в листе с
              // content-driven высотой она схлопнулась бы в ноль.
              cn('mobile-sheet rounded-t-2xl border-t p-0 pb-safe', SHEET_BOTTOM_HEIGHT)
            : cn(SHEET_PANEL_WIDTH, 'border-l p-0')
        )}
      >
        <SheetTitle className="sr-only">Контекст главы</SheetTitle>
        <SheetDescription className="sr-only">
          Значки разделов главы: замысел, правки, план с точкой зрения, идеи и арки
        </SheetDescription>
        <AppErrorBoundary variant="panel" scope="layout.context-drawer">
          <ContextPanel
            onOpenFinale={() => emitAppCommand({ type: 'open-finale', step: 'mode' })}
            // В листе «свернуть» и «закрыть» — одно действие: лист уходит.
            onCollapse={() => onContextOpenChange(false)}
            sheet
          />
        </AppErrorBoundary>
      </SheetContent>
    </Sheet>
  </>
);
