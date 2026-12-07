import React, { useState } from 'react';
import { ChevronDown, Sparkles, Wand2 } from 'lucide-react';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { StylePresetDialog } from './StylePresetDialog';
import type { AuthorStylePreset } from '../../data/schemas';
import { cn } from '@/lib/utils';

export interface StyleCreateMenuProps {
  /** Открыть диалог «Своя манера» (внешний чат или сборка моделью). */
  onRequestCustomStyle?: () => void;
  /** Подпись кнопки. */
  label?: string;
  /** Куда положить собранный вручную пресет: сразу в стиль книги. */
  onPresetCreated?: (preset: AuthorStylePreset) => void;
  /** Компактный вид — кнопка `xs` в строке заголовка, а не во всю ширину. */
  compact?: boolean;
}

/**
 * «Своя манера» — **один** вход с двумя путями.
 *
 * Раньше на этом месте жила кнопка «Свой стиль (внешний чат)», а пресеты
 * создавались в другом месте Библиотеки. Теперь это меню: собрать пресет
 * вручную (`StylePresetDialog`) или пройти диалог «Своя манера»
 * (`CustomStyleWizard`, канал «внешний чат»/«API»).
 */
export const StyleCreateMenu: React.FC<StyleCreateMenuProps> = ({
  onRequestCustomStyle,
  label = 'Своя манера',
  onPresetCreated,
  compact = false,
}) => {
  const [presetDialogOpen, setPresetDialogOpen] = useState(false);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            data-testid="author-picker-create-style"
            className={cn(
              'gap-1.5 rounded-xl text-2xs text-primary hover:border-primary/20 hover:bg-primary/15 hover:text-primary dark:text-primary',
              compact ? 'h-7 px-2' : 'h-8 w-full border-dashed'
            )}
          >
            <Wand2 className="h-3.5 w-3.5" /> {label}
            <ChevronDown className={cn('h-3.5 w-3.5 opacity-60', !compact && 'ml-auto')} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-72 rounded-xl p-1.5">
          <DropdownMenuItem
            data-testid="style-create-preset"
            onSelect={() => setPresetDialogOpen(true)}
            className="cursor-pointer items-start gap-2 rounded-lg px-2 py-2"
          >
            <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
            <span className="min-w-0">
              <span className="block text-xs font-medium text-zinc-800 dark:text-zinc-100">
                Собрать вручную
              </span>
              <span className="block text-2xs leading-snug text-muted-foreground">
                Операторы, образец и антипаттерны — без модели
              </span>
            </span>
          </DropdownMenuItem>
          <DropdownMenuItem
            data-testid="style-create-chat"
            disabled={!onRequestCustomStyle}
            onSelect={() => onRequestCustomStyle?.()}
            className="cursor-pointer items-start gap-2 rounded-lg px-2 py-2"
          >
            <Wand2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
            <span className="min-w-0">
              <span className="block text-xs font-medium text-zinc-800 dark:text-zinc-100">
                Собрать с моделью
              </span>
              <span className="block text-2xs leading-snug text-muted-foreground">
                Опишите, на кого опираться, — модель соберёт операторы
              </span>
            </span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {presetDialogOpen && (
        <StylePresetDialog
          preset={null}
          onClose={() => setPresetDialogOpen(false)}
          onSaved={preset => onPresetCreated?.(preset)}
        />
      )}
    </>
  );
};
