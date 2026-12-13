import { Feather } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Button } from '../ui/button';
import { MannerPicker } from './MannerPicker';
import type { MannerView } from './useMannerSelection';
import type { AuthorStylePreset } from '../../data/schemas';

/**
 * Диалог «Стиль книги» из мастера настройки.
 *
 * Каталог из 240 записей больше не живёт в шаге: в плитке достаточно одного чипа
 * манеры. Внутри диалога — тот же `MannerPicker`, что и в модалке «Стиль книги»:
 * один список манер (парные жанрам → остальные жанровые → свои) и панель
 * операторов. Авторов и весов здесь нет: манера одна.
 */
export interface StylePickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Жанры книги: парные пресеты поднимаются наверх. */
  selectedGenres: string[];
  /** Текущая манера книги. */
  manner: MannerView | null;
  /** Поставить манеру вместо текущей. */
  onApply: (preset: AuthorStylePreset) => void;
  /** Открыть диалог «Своя манера». */
  onRequestCustomStyle: () => void;
  /** Свои пресеты из Библиотеки. */
  presets: AuthorStylePreset[];
  /** Встроенные жанровые пресеты. */
  genrePresets: AuthorStylePreset[];
}

export function StylePickerDialog({
  open,
  onOpenChange,
  selectedGenres,
  manner,
  onApply,
  onRequestCustomStyle,
  presets,
  genrePresets,
}: StylePickerDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[85vh] w-[calc(100vw-2rem)] max-w-3xl flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:w-full"
        data-testid="style-picker-dialog"
      >
        <DialogHeader className="border-b border-zinc-200/80 px-5 py-4 dark:border-zinc-800">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Feather className="h-4 w-4 text-primary" /> Стиль книги
          </DialogTitle>
          <DialogDescription className="text-xs">
            Манера одна: жанровый пресет, свой пресет или собранная моделью. Её операторы уходят в
            промпты книги.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 scrollbar-soft">
          <MannerPicker
            genrePresets={genrePresets}
            customPresets={presets}
            selectedGenres={selectedGenres}
            manner={manner}
            onApply={onApply}
            onRequestCustomStyle={onRequestCustomStyle}
          />
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-zinc-200/80 px-4 py-3 dark:border-zinc-800">
          <span className="text-2xs text-muted-foreground">
            {manner ? `Манера: «${manner.name}»` : 'Манера не выбрана'}
          </span>
          <Button
            onClick={() => onOpenChange(false)}
            className="rounded-xl text-xs"
            data-testid="style-dialog-done"
          >
            Готово
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
