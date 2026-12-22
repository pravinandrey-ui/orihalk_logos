import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";

import { cn } from "@/lib/utils";
import { guardOutsideDismiss } from "@/utils/dialogGuard";
import { DialogPresenceMarker } from "./dialog-presence-marker";

const Dialog = DialogPrimitive.Root;

const DialogTrigger = DialogPrimitive.Trigger;

const DialogPortal = DialogPrimitive.Portal;

const DialogClose = DialogPrimitive.Close;

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 layer-dialog bg-zinc-950/70 backdrop-blur-md data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className,
    )}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

/**
 * Содержимое диалога.
 *
 * `showClose` — крестик в правом верхнем углу. По умолчанию он есть, но диалог
 * со своей шапкой (степпер мастера, настройки API, версия) сам держит действия
 * справа, и «прибитый» крестик наезжал на них. Тогда крестик выключается, а
 * закрывает диалог собственная кнопка или `Escape`.
 */
const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    showClose?: boolean;
    /** Не рисовать затемнение: диалог живёт рядом с встроенной панелью чата. */
    showOverlay?: boolean;
    /** Не скрывать встроенный чат, пока открыт этот диалог. */
    keepChatDock?: boolean;
  }
>(({ className, children, onInteractOutside, showClose = true, showOverlay = true, keepChatDock = false, ...props }, ref) => {
  return (
  <DialogPortal>
    {showOverlay && <DialogOverlay />}
    <DialogPrimitive.Content
      ref={ref}
      // Клики по верхним слоям (плашка «Генерация ИИ», тосты) не закрывают
      // диалог: иначе локальное состояние модала теряется на полуслове.
      onInteractOutside={guardOutsideDismiss(event => {
        // Без подложки диалог живёт рядом с панелью чата: клик по чату не должен
        // закрывать форму и терять вставленный ответ.
        if (!showOverlay) {
          event.preventDefault();
          return;
        }
        onInteractOutside?.(event);
      })}
      className={cn(
        "fixed left-[50%] top-[50%] layer-dialog-content grid w-full max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 rounded-2xl border border-zinc-300 bg-card p-6 shadow-lg ring-1 ring-zinc-900/5 duration-200 dark:border-zinc-700 dark:ring-white/10 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%]",
        className,
      )}
      {...props}
    >
      {/* Присутствие модала: плавающие элементы (плашка генерации) прячутся,
          пока открыт хоть один диалог. Маркер — внутри `Content`: Radix
          рендерит детей только при `open`, поэтому счётчик совпадает с
          реальным показом (в обёртке он считал бы все диалоги дерева). */}
      <DialogPresenceMarker keepChatDock={keepChatDock} />
      {children}
      {showClose && (
        <DialogPrimitive.Close
          data-testid="dialog-close"
          aria-label="Закрыть"
          className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none"
        >
          <X className="h-4 w-4" />
          <span className="sr-only">Закрыть</span>
        </DialogPrimitive.Close>
      )}
    </DialogPrimitive.Content>
  </DialogPortal>
  );
});
DialogContent.displayName = DialogPrimitive.Content.displayName;

const DialogHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col space-y-1.5 text-center sm:text-left",
      className,
    )}
    {...props}
  />
);
DialogHeader.displayName = "DialogHeader";

const DialogFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2",
      className,
    )}
    {...props}
  />
);
DialogFooter.displayName = "DialogFooter";

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn(
      "text-lg font-semibold leading-none tracking-tight",
      className,
    )}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogClose,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};
