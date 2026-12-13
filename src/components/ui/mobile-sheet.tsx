import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { guardOutsideDismiss } from '@/utils/dialogGuard';
import { DialogPresenceMarker } from './dialog-presence-marker';
import {
  ModalHeaderIcon,
  modalHeaderDescriptionClass,
  modalHeaderTitleClass,
  type ModalIconTone,
} from './modal-header';

export interface MobileSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Заголовок: видимый в шапке листа, если не задан `header`. */
  title?: React.ReactNode;
  description?: React.ReactNode;
  /** Только глиф 20px: акцентный квадрат рисует лист (как и десктопный диалог). */
  icon?: React.ReactNode;
  /** Тон квадрата иконки (см. `ModalHeaderIcon`). */
  iconTone?: ModalIconTone;
  /**
   * Своя шапка вместо встроенной. Как и в `ModalShell`, вызывающий код сам
   * рендерит `DialogTitle` — иначе Radix предупредит о доступности.
   */
  header?: React.ReactNode;
  /** Действия справа от заголовка (как `headerActions` в `ModalShell`). */
  headerActions?: React.ReactNode;
  /** Строка действий: обычно `ModalFooter`, поэтому обёртку лист не добавляет. */
  footer?: React.ReactNode;
  /** `false` — контент во всю ширину без боковых отступов. */
  padded?: boolean;
  bodyClassName?: string;
  /** Ссылка на прокручиваемое тело: сброс прокрутки при смене шага мастера. */
  bodyRef?: React.Ref<HTMLDivElement>;
  className?: string;
  /** Заголовок и описание только для скринридеров (палитра команд). */
  srOnlyTitle?: boolean;
  /** Скрыть крестик: полноэкранные сценарии закрываются своим действием. */
  hideClose?: boolean;
  /** `data-testid` листа — тот же, что у диалога на десктопе. */
  testId?: string;
  /** Не скрывать встроенный чат, пока открыт лист. */
  keepChatDock?: boolean;
  children?: React.ReactNode;
}

/** Порог закрытия свайпом: треть высоты листа, но не меньше 80px. */
const CLOSE_THRESHOLD_RATIO = 0.3;
const CLOSE_THRESHOLD_MIN = 80;

/**
 * Нижний лист — мобильная оболочка диалогов и панелей.
 *
 * Один компонент на все случаи (модалки через `ModalShell`, палитра команд,
 * листы рабочей зоны): так «обрезанного десктопа» на телефоне не остаётся —
 * ветка «телефон → лист» живёт в общей оболочке, а не в каждой модалке.
 *
 * Инварианты слоёв соблюдены: `layer-dialog` (z-index 50) у подложки и листа,
 * `guardOutsideDismiss` — клик по плашке активности API (z-index 60,
 * `data-dialog-guard`) не закрывает лист. Свайп вниз — закрытие, `Escape` и
 * клик по подложке работают как раньше.
 */
export const MobileSheet: React.FC<MobileSheetProps> = ({
  open,
  onOpenChange,
  title,
  description,
  icon,
  iconTone = 'primary',
  header,
  headerActions,
  footer,
  padded = true,
  bodyClassName,
  bodyRef,
  className,
  srOnlyTitle = false,
  hideClose = false,
  testId,
  keepChatDock = false,
  children,
}) => {
  const contentRef = React.useRef<HTMLDivElement | null>(null);
  const startYRef = React.useRef<number | null>(null);
  const heightRef = React.useRef(0);
  const [dragOffset, setDragOffset] = React.useState(0);

  /** Свайп начинается только за ручку: прокрутка тела листа не двигает его. */
  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    // Гасим начало выделения: иначе жест по ручке «протягивает» выделение по
    // заголовку и описанию листа вместо перетаскивания.
    event.preventDefault();
    startYRef.current = event.clientY;
    heightRef.current = contentRef.current?.getBoundingClientRect().height ?? 0;
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (startYRef.current === null) return;
    const delta = event.clientY - startYRef.current;
    setDragOffset(delta > 0 ? delta : 0);
  };

  const handlePointerUp = () => {
    if (startYRef.current === null) return;
    const threshold = Math.max(CLOSE_THRESHOLD_MIN, heightRef.current * CLOSE_THRESHOLD_RATIO);
    const shouldClose = dragOffset > threshold;
    startYRef.current = null;
    setDragOffset(0);
    if (shouldClose) onOpenChange(false);
  };

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 layer-dialog bg-zinc-950/60 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          ref={contentRef}
          data-testid={testId}
          data-variant="sheet"
          // Radix сам ставит aria-describedby; без описания атрибут снимаем,
          // иначе он предупреждает о «Missing Description».
          {...(header === undefined && !description ? { 'aria-describedby': undefined } : {})}
          onInteractOutside={guardOutsideDismiss()}
          style={dragOffset > 0 ? { transform: `translateY(${dragOffset}px)` } : undefined}
          className={cn(
            'mobile-sheet fixed inset-x-0 bottom-0 layer-dialog-content flex flex-col gap-0 overflow-hidden rounded-t-2xl border-t border-border bg-background pb-safe shadow-lg',
            'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:duration-200 data-[state=open]:duration-300',
            'data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom',
            className
          )}
        >
          {/* Лист обходит общий `SheetContent`, поэтому маркер присутствия —
              здесь: пока лист открыт, плашка генерации не перекрывает его. */}
          <DialogPresenceMarker keepChatDock={keepChatDock} />
          {/* Ручка-захват: единственная зона свайпа, 20px по высоте. */}
          <div
            data-testid="mobile-sheet-handle"
            aria-hidden
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="flex h-5 w-full shrink-0 cursor-grab touch-none items-center justify-center active:cursor-grabbing"
          >
            <span className="h-1.5 w-10 rounded-full bg-zinc-300 dark:bg-zinc-700" />
          </div>

          {header !== undefined ? (
            // Своя шапка резервирует место под крестик сама (как `WizardHeader`):
            // лист не добавляет второй отступ, иначе справа появляется пустая полоса.
            <div className="min-w-0 shrink-0">{header}</div>
          ) : (
            <div className={cn('flex shrink-0 items-center gap-3 pb-2 pr-14 text-left', padded ? 'px-5' : 'px-4')}>
              {icon ? <ModalHeaderIcon tone={iconTone}>{icon}</ModalHeaderIcon> : null}
              <div className="min-w-0 flex-1">
                <DialogPrimitive.Title
                  className={cn(srOnlyTitle ? 'sr-only' : modalHeaderTitleClass)}
                >
                  {title ?? <span className="sr-only">Диалог</span>}
                </DialogPrimitive.Title>
                {description ? (
                  <DialogPrimitive.Description
                    className={cn(srOnlyTitle ? 'sr-only' : modalHeaderDescriptionClass)}
                  >
                    {description}
                  </DialogPrimitive.Description>
                ) : null}
              </div>
              {headerActions ? (
                <div className="flex shrink-0 items-center gap-1.5">{headerActions}</div>
              ) : null}
            </div>
          )}

          <div
            ref={bodyRef}
            className={cn(
              'min-h-0 min-w-0 flex-1 overflow-y-auto scrollbar-soft',
              padded && 'px-5 pb-4',
              bodyClassName
            )}
          >
            {children}
          </div>

          {footer ? <div className="min-h-0 shrink-0">{footer}</div> : null}

          {!hideClose && (
            <DialogPrimitive.Close
              data-testid="sheet-close"
              aria-label="Закрыть"
              className="absolute right-2.5 top-3 flex h-9 w-9 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <X className="h-4 w-4" />
            </DialogPrimitive.Close>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
};
