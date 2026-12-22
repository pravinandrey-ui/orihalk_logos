import React from 'react';
import {
  Bold,
  ImagePlus,
  Italic,
  List,
  MoreHorizontal,
  NotebookPen,
  Quote,
  SquareTerminal,
  Superscript,
  Underline,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import {
  EDITOR_MARKS,
  type EditorMarkDefinition,
  type EditorMarkIcon,
  type EditorMarkId,
} from '../../utils/editorMarkup';

/** Иконка марки: реестр хранит имя, панель — единственное место маппинга. */
const MARK_ICONS: Record<EditorMarkIcon, React.ComponentType<{ className?: string }>> = {
  bold: Bold,
  italic: Italic,
  underline: Underline,
  quote: Quote,
  terminal: SquareTerminal,
  footnote: Superscript,
  list: List,
  scene: MoreHorizontal,
};

const BUTTON =
  'flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg text-muted-foreground transition-colors hover:bg-zinc-200/60 hover:text-zinc-900 dark:hover:bg-zinc-800/70 dark:hover:text-zinc-100';

const INLINE_MARKS: EditorMarkId[] = ['bold', 'italic', 'underline'];
const BLOCK_MARKS: Array<{ id: EditorMarkId; label: string }> = [
  { id: 'quote', label: 'Цитата' },
  { id: 'list', label: 'Список' },
  { id: 'system', label: 'Система' },
  { id: 'scene', label: 'Сцена' },
  { id: 'footnote', label: 'Сноска' },
];

const markOf = (id: EditorMarkId): EditorMarkDefinition =>
  EDITOR_MARKS.find(mark => mark.id === id) ?? EDITOR_MARKS[0];

interface ToolButtonProps {
  testId: string;
  label: string;
  hint: string;
  icon: React.ReactNode;
  text?: string;
  /** В верхней строке длинные подписи показываем только на очень широком экране. */
  compactText?: boolean;
  onMouseDown?: (event: React.MouseEvent) => void;
  onClick: () => void;
}

const ToolButton: React.FC<ToolButtonProps> = ({
  testId,
  label,
  hint,
  icon,
  text,
  compactText = false,
  onMouseDown,
  onClick,
}) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <button
        type="button"
        aria-label={label}
        data-testid={testId}
        onMouseDown={onMouseDown}
        onClick={onClick}
        className={cn(
          BUTTON,
          compactText ? 'w-8' : text ? 'px-2 text-2xs font-medium' : 'w-8',
          'tap-target'
        )}
      >
        {icon}
        {text && (
          <span className={cn('whitespace-nowrap', compactText && 'hidden')}>
            {text}
          </span>
        )}
      </button>
    </TooltipTrigger>
    <TooltipContent side="bottom" className="max-w-[280px] text-xs leading-snug">
      {hint}
    </TooltipContent>
  </Tooltip>
);

export interface EditorToolbarActions {
  onFormat: (mark: EditorMarkId) => void;
  onInsertImage?: () => void;
  onEpigraph?: () => void;
  onAddNote?: () => void;
}

export interface EditorTopToolbarProps extends EditorToolbarActions {
  /**
   * `panel` — отдельная строка над текстом (узкий экран / режим фокусировки).
   * `bar` — встроена в верхнюю строку рабочей зоны, без своей рамки и отступов.
   */
  variant?: 'panel' | 'bar';
}

/**
 * Верхняя панель редактора в духе офисных приложений.
 *
 * Заменила вертикальный рейл `#`: инструменты всегда видны наверху, над
 * названием и текстом главы. Слева — начертание, затем абзац и разметка,
 * справа — вставка иллюстрации, эпиграф и заметка. На узком экране кнопки
 * переносятся на следующую строку, поэтому ни одна вставка не прячется за
 * краем; на широком — одна строка.
 */
export const EditorTopToolbar: React.FC<EditorTopToolbarProps> = ({
  onFormat,
  onInsertImage,
  onEpigraph,
  onAddNote,
  variant = 'panel',
}) => {
  const keepSelection = (event: React.MouseEvent) => event.preventDefault();
  const inBar = variant === 'bar';

  return (
    <div
      role="toolbar"
      aria-label="Форматирование текста главы"
      data-testid="format-toolbar"
      data-orientation="top"
      data-variant={variant}
      className={cn(
        'flex shrink-0 items-center gap-0.5',
        inBar
          ? 'min-h-0 min-w-0 overflow-x-auto scrollbar-none'
          : 'min-h-10 flex-wrap border-b border-zinc-200/80 bg-zinc-50/70 px-2 py-1 dark:border-zinc-800/80 dark:bg-zinc-900/40 sm:flex-nowrap sm:overflow-x-auto sm:scrollbar-none sm:px-3'
      )}
    >
      <div role="group" aria-label="Начертание" className="flex shrink-0 items-center gap-0.5">
        {INLINE_MARKS.map(id => {
          const mark = markOf(id);
          const Icon = MARK_ICONS[mark.icon];
          return (
            <ToolButton
              key={id}
              testId={`editor-format-${id}`}
              label={mark.label}
              hint={mark.hint}
              icon={<Icon className="h-3.5 w-3.5" />}
              onMouseDown={keepSelection}
              onClick={() => onFormat(id)}
            />
          );
        })}
      </div>

      <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-border" />

      <div role="group" aria-label="Абзац и разметка" className="flex shrink-0 items-center gap-0.5">
        {BLOCK_MARKS.map(({ id, label }) => {
          const mark = markOf(id);
          const Icon = MARK_ICONS[mark.icon];
          return (
            <ToolButton
              key={id}
              testId={`editor-format-${id}`}
              label={label}
              hint={mark.hint}
              icon={<Icon className="h-3.5 w-3.5" />}
              text={label}
              compactText={inBar}
              onMouseDown={keepSelection}
              onClick={() => onFormat(id)}
            />
          );
        })}
      </div>

      {(onInsertImage || onEpigraph || onAddNote) && (
        <>
          <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-border" />
          <div role="group" aria-label="Вставка" className="flex shrink-0 items-center gap-0.5">
            {onAddNote && (
              <ToolButton
                testId="editor-add-note"
                label="Добавить заметку"
                hint="Короткая мысль к выделенному фрагменту"
                icon={<NotebookPen className="h-3.5 w-3.5" />}
                text="Заметка"
                compactText={inBar}
                onMouseDown={keepSelection}
                onClick={onAddNote}
              />
            )}
            {onInsertImage && (
              <ToolButton
                testId="editor-insert-image"
                label="Вставить иллюстрацию"
                hint="Иллюстрация — картинка встанет отдельным блоком"
                icon={<ImagePlus className="h-3.5 w-3.5" />}
                text="Иллюстрация"
                compactText={inBar}
                onMouseDown={keepSelection}
                onClick={onInsertImage}
              />
            )}
            {onEpigraph && (
              <ToolButton
                testId="editor-epigraph"
                label="Эпиграф главы"
                hint="Эпиграф — цитата перед текстом главы"
                icon={<Quote className="h-3.5 w-3.5" />}
                text="Эпиграф"
                compactText={inBar}
                onMouseDown={keepSelection}
                onClick={onEpigraph}
              />
            )}
          </div>
        </>
      )}
    </div>
  );
};
