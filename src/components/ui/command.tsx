import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Command as CommandPrimitive } from 'cmdk';
import { cn } from '@/lib/utils';
import { guardOutsideDismiss } from '@/utils/dialogGuard';
import { DialogPresenceMarker } from './dialog-presence-marker';
import { useUiDensity } from '../../hooks/useUiDensity';
import { MobileSheet } from './mobile-sheet';

/**
 * Примитивы Command Palette на `cmdk`, стилизованные под тему приложения
 * (zinc/violet): без дефолтного вида shadcn, с курсором-подсветкой и `kbd`-бейджами.
 */
const Command = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive>
>(({ className, ...props }, ref) => (
  <CommandPrimitive
    ref={ref}
    className={cn('flex h-full w-full flex-col text-zinc-900 dark:text-zinc-100', className)}
    {...props}
  />
));
Command.displayName = CommandPrimitive.displayName;

const CommandInput = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive.Input>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Input>
>(({ className, ...props }, ref) => (
  <CommandPrimitive.Input
    ref={ref}
    className={cn(
      // Поле палитры «безрамочное»: глобальный `:focus-visible` рисует ring-2
      // поверх шапки с border-b и читается как вторая рамка. Подсказку фокуса
      // даёт фон всей шапки (`focus-within` в `CommandPalette`).
      'h-11 w-full bg-transparent text-sm text-zinc-900 outline-none placeholder:text-muted-foreground focus-visible:ring-0 focus-visible:ring-offset-0 disabled:cursor-not-allowed disabled:opacity-50 dark:text-zinc-100',
      className
    )}
    {...props}
  />
));
CommandInput.displayName = CommandPrimitive.Input.displayName;

const CommandList = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.List>
>(({ className, ...props }, ref) => (
  <CommandPrimitive.List
    ref={ref}
    className={cn('max-h-[22rem] overflow-y-auto overflow-x-hidden p-2 scrollbar-soft', className)}
    {...props}
  />
));
CommandList.displayName = CommandPrimitive.List.displayName;

const CommandEmpty = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive.Empty>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Empty>
>(({ className, ...props }, ref) => (
  <CommandPrimitive.Empty
    ref={ref}
    className={cn('py-10 text-center text-xs text-muted-foreground', className)}
    {...props}
  />
));
CommandEmpty.displayName = CommandPrimitive.Empty.displayName;

const CommandGroup = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive.Group>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Group>
>(({ className, ...props }, ref) => (
  <CommandPrimitive.Group
    ref={ref}
    className={cn(
      'overflow-hidden text-zinc-900 dark:text-zinc-100',
      '[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2.5 [&_[cmdk-group-heading]]:text-2xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground',
      className
    )}
    {...props}
  />
));
CommandGroup.displayName = CommandPrimitive.Group.displayName;

const CommandSeparator = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive.Separator>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <CommandPrimitive.Separator
    ref={ref}
    className={cn('my-1.5 h-px bg-zinc-200/70 dark:bg-zinc-800/70', className)}
    {...props}
  />
));
CommandSeparator.displayName = CommandPrimitive.Separator.displayName;

const CommandItem = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Item>
>(({ className, ...props }, ref) => (
  <CommandPrimitive.Item
    ref={ref}
    className={cn(
      'relative flex cursor-pointer select-none items-center gap-2.5 rounded-2xl px-2 py-1.5 text-xs outline-none transition-colors',
      'data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-45',
      'data-[selected=true]:bg-primary/10 dark:data-[selected=true]:bg-primary/40',
      className
    )}
    {...props}
  />
));
CommandItem.displayName = CommandPrimitive.Item.displayName;

/** Правый бейдж-хоткей в строке палитры. */
const CommandShortcut: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className,
}) => (
  <span
    className={cn(
      'ml-auto shrink-0 rounded-lg border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-mono text-2xs leading-none text-muted-foreground dark:border-zinc-800 dark:bg-zinc-900 dark:text-muted-foreground',
      className
    )}
  >
    {children}
  </span>
);

/** Цветной «квадратик» с иконкой слева от строки палитры. */
const CommandIcon: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className,
}) => (
  <span
    className={cn(
      'flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border border-zinc-200/80 bg-zinc-50 text-muted-foreground dark:border-zinc-800 dark:bg-zinc-900 dark:text-muted-foreground',
      className
    )}
  >
    {children}
  </span>
);

interface CommandDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
  className?: string;
}

/**
 * Оболочка палитры: полупрозрачный оверлей с блюром и панель `max-w-xl`.
 * Построена на Radix Dialog (тот же примитив, что и `ui/dialog.tsx`), но со
 * своим оверлеем — стиль палитры не совпадает с обычными модалками.
 *
 * На телефоне палитра — почти полноэкранный нижний лист: `top-[10%]` панель на
 * 390px превращается в узкую полосу, а поиск по главам нужен именно там.
 */
const CommandDialog: React.FC<CommandDialogProps> = ({
  open,
  onOpenChange,
  children,
  className,
}) => {
  const { isCompact } = useUiDensity();

  if (isCompact) {
    return (
      <MobileSheet
        open={open}
        onOpenChange={onOpenChange}
        title="Поиск и команды"
        description="Быстрые переходы между главами и разделами, запуск агентов и действия приложения"
        srOnlyTitle
        padded={false}
        className="h-[88dvh]"
        testId="command-palette-sheet"
      >
        {children}
      </MobileSheet>
    );
  }

  return (
  <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 layer-dialog bg-zinc-950/40 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
      <DialogPrimitive.Content
        // Палитра — тоже модальный Radix Dialog, но со своим оверлеем, поэтому
        // guard из `ui/dialog.tsx` сюда не доезжает: клик по плашке «Генерация
        // ИИ» закрывал поиск вместе с набранным запросом.
        onInteractOutside={guardOutsideDismiss()}
        className={cn(
          'fixed left-1/2 top-[10%] layer-dialog-content w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-2xl border border-zinc-200/80 bg-white shadow-lg outline-none dark:border-zinc-800 dark:bg-zinc-950',
          'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95',
          className
        )}
      >
        {/* Палитра обходит общий `DialogContent`, поэтому маркер присутствия
            ставим здесь: пока она открыта, плашка генерации не перекрывает её. */}
        <DialogPresenceMarker />
        <DialogPrimitive.Title className="sr-only">Поиск и команды</DialogPrimitive.Title>
        <DialogPrimitive.Description className="sr-only">
          Быстрые переходы между главами и разделами, запуск агентов и действия приложения
        </DialogPrimitive.Description>
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  </DialogPrimitive.Root>
  );
};

export {
  Command,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandSeparator,
  CommandItem,
  CommandShortcut,
  CommandIcon,
  CommandDialog,
};
