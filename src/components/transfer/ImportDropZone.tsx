import React from 'react';
import { cn } from '@/lib/utils';
import { IMPORT } from '../icons/semantics';

interface ImportDropZoneProps {
  dragging: boolean;
  onDraggingChange: (dragging: boolean) => void;
  onFile: (file: File | undefined) => void;
  /** Ссылка на скрытый `input`: клик по зоне открывает выбор файла. */
  inputRef: React.RefObject<HTMLInputElement | null>;
}

/**
 * Зона загрузки JSON: перетаскивание и выбор файла — одно действие.
 *
 * Вынесена из мастера как отдельный шаг: у неё своё состояние наведения, свой
 * скрытый `input` и одно правило — «файл уходит в `onFile`».
 */
export const ImportDropZone: React.FC<ImportDropZoneProps> = ({
  dragging,
  onDraggingChange,
  onFile,
  inputRef,
}) => (
  <div
    onDragOver={e => {
      e.preventDefault();
      onDraggingChange(true);
    }}
    onDragLeave={() => onDraggingChange(false)}
    onDrop={e => {
      e.preventDefault();
      onDraggingChange(false);
      onFile(e.dataTransfer.files?.[0]);
    }}
    onClick={() => inputRef.current?.click()}
    className={cn(
      'flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed p-6 text-center transition-colors',
      dragging
        ? 'border-primary/40 bg-primary/10 dark:border-primary/30 dark:bg-primary/15'
        : 'border-zinc-300 hover:border-primary/25 hover:bg-zinc-50 dark:border-zinc-700 dark:hover:border-primary/30 dark:hover:bg-zinc-900/60'
    )}
  >
    <IMPORT className="h-5 w-5 text-primary" />
    <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-200">
      Перетащите JSON-файл сюда
    </span>
    <span className="text-2xs text-muted-foreground">
      или нажмите, чтобы выбрать файл (книга, набор книг, промпты агентов, полный бэкап)
    </span>
    <input
      type="file"
      ref={inputRef}
      accept=".json,application/json"
      className="hidden"
      // Программный click() всплывает к зоне дропа — гасим, иначе цикл.
      onClick={e => e.stopPropagation()}
      onChange={e => {
        onFile(e.target.files?.[0]);
        e.target.value = '';
      }}
    />
  </div>
);
