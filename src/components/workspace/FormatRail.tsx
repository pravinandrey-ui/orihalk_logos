import React from 'react';
import {
  Bold,
  Hash,
  ImagePlus,
  Italic,
  List,
  MoreHorizontal,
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

/** Нейтральный стиль кнопки рейла: ghost — hover без заливки. */
const RAIL_BUTTON =
  'flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-zinc-100/80 hover:text-zinc-900 dark:hover:bg-zinc-800/60 dark:hover:text-zinc-100';

/**
 * Рамка рейла — та же, что у текста главы: еле заметная и появляется только при
 * наведении или фокусе внутри. В покое виден один `#`, поэтому панель не спорит
 * с текстом и не читается как вторая карточка.
 */
const RAIL_FRAME = [
  'rounded-xl border border-transparent transition-colors',
  'hover:border-zinc-200/60 hover:bg-white/50 focus-within:border-zinc-200/60 focus-within:bg-white/50',
  'dark:hover:border-zinc-800/60 dark:hover:bg-zinc-900/40 dark:focus-within:border-zinc-800/60 dark:focus-within:bg-zinc-900/40',
].join(' ');

interface FormatRailProps {
  onFormat: (mark: EditorMarkId) => void;
  /** Свёрнут: видны только `#`; ширина при этом не меняется — текст не сдвигается. */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  /**
   * `vertical` — рейл слева от текста (десктоп и планшет);
   * `horizontal` — полоса инструментов в нижнюю линию (легаси-слой);
   * `pill` — плавающая пилюля в правом нижнем углу текста (телефон).
   */
  orientation?: 'vertical' | 'horizontal' | 'pill';
  /** Какой набор марок показать. По умолчанию — весь реестр. */
  marks?: readonly EditorMarkDefinition[];
  /**
   * Где стоит переключатель `#`: в начале (вертикальный рейл) или в конце
   * (пилюля на телефоне). У пилюли `end` — раскрытие/сворачивание происходит в
   * одной точке экрана: марки «наезжают» слева, а `#` не двигается.
   */
  togglePosition?: 'start' | 'end';
  /**
   * Вставка иллюстрации. Кнопка живёт здесь же, рядом с марками: «вставить
   * картинку» — такое же действие над текстом, как «сделать курсивом», и
   * отдельной панели для него не нужно.
   */
  onInsertImage?: () => void;
  /**
   * Эпиграф главы. Инструмент стоит рядом с иллюстрацией: и то и другое —
   * действие над главой, а не марка внутри абзаца. Он не ставит маркер в текст,
   * поэтому и не входит в `EDITOR_MARKS`.
   */
  onEpigraph?: () => void;
  className?: string;
}

const MarkButton: React.FC<{
  mark: EditorMarkDefinition;
  onFormat: (mark: EditorMarkId) => void;
  tooltipSide: 'right' | 'top' | 'bottom';
  rounded?: string;
}> = ({ mark, onFormat, tooltipSide, rounded = 'rounded-lg' }) => {
  const Icon = MARK_ICONS[mark.icon];
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={mark.label}
          data-testid={`editor-format-${mark.id}`}
          // Клик по панели не должен уводить фокус из текста: вместе с ним
          // теряется выделение, на котором работает марка.
          onMouseDown={event => event.preventDefault()}
          onClick={() => onFormat(mark.id)}
          className={cn(RAIL_BUTTON, 'tap-target', rounded)}
        >
          <Icon className="h-3.5 w-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent side={tooltipSide} className="text-xs">
        {mark.hint}
      </TooltipContent>
    </Tooltip>
  );
};

/**
 * Панель форматирования главы — вертикальный рейл `#`.
 *
 * Живёт в той же нескролливающейся зоне, что и название главы: скроллится
 * только текст, инструменты всегда на виду. Переключатель у рейла ровно один —
 * кнопка `#` сверху: она в одном и том же месте и открывает, и закрывает
 * марки, поэтому второго места переключения нет.
 *
 * Геометрия: рамка облегает набор инструментов (высоту задаёт содержимое, а не
 * колонка), ширина постоянная — как в раскрытом состоянии, — поэтому
 * раскрытие не сдвигает текст. Поведение одинаково на всех ширинах.
 */
export const FormatRail: React.FC<FormatRailProps> = ({
  onFormat,
  collapsed = false,
  onToggleCollapsed,
  orientation = 'vertical',
  marks = EDITOR_MARKS,
  togglePosition,
  onInsertImage,
  onEpigraph,
  className,
}) => {
  const vertical = orientation === 'vertical';
  const pill = orientation === 'pill';
  // Пилюля стоит внизу экрана: подсказка открывается вверх, иначе она уходила
  // бы под нижние вкладки телефона и обрезалась бы.
  const tooltipSide = vertical ? 'right' : 'top';
  // У пилюли переключатель по умолчанию справа: «открыть/закрыть» — одна точка.
  const toggleAtEnd = (togglePosition ?? (pill ? 'end' : 'start')) === 'end';

  const toggleButton = (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-expanded={!collapsed}
          aria-label={
            collapsed
              ? 'Показать инструменты форматирования'
              : 'Свернуть инструменты форматирования'
          }
          data-testid="format-rail-toggle"
          className={cn(RAIL_BUTTON, 'tap-target', pill && 'rounded-full')}
        >
          <Hash className="h-3.5 w-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent side={tooltipSide} className="text-xs">
        {collapsed ? 'Показать инструменты форматирования' : 'Свернуть инструменты форматирования'}
      </TooltipContent>
    </Tooltip>
  );

  const markButtons = !collapsed
    ? marks.map(mark => (
        <MarkButton
          key={mark.id}
          mark={mark}
          onFormat={onFormat}
          tooltipSide={tooltipSide}
          rounded={pill ? 'rounded-full' : undefined}
        />
      ))
    : null;

  const insertImageButton =
    !collapsed && onInsertImage ? (
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label="Вставить иллюстрацию"
            data-testid="editor-insert-image"
            // Фокус остаётся в тексте: иначе теряется позиция каретки, куда
            // должна встать картинка.
            onMouseDown={event => event.preventDefault()}
            onClick={onInsertImage}
            className={cn(RAIL_BUTTON, 'tap-target', pill ? 'rounded-full' : undefined)}
          >
            <ImagePlus className="h-3.5 w-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side={tooltipSide} className="text-xs">
          Иллюстрация — картинка встанет отдельным блоком
        </TooltipContent>
      </Tooltip>
    ) : null;

  /**
   * Эпиграф — инструмент главы, а не марка абзаца: он открывает диалог и ничего
   * не вставляет в текст. Стоит рядом с иллюстрацией, потому что это такое же
   * действие над главой.
   */
  const epigraphButton =
    !collapsed && onEpigraph ? (
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label="Эпиграф главы"
            data-testid="editor-epigraph"
            // Диалог открывается, но каретка не теряется: `mousedown` не уводит фокус.
            onMouseDown={event => event.preventDefault()}
            onClick={onEpigraph}
            className={cn(RAIL_BUTTON, 'tap-target', pill ? 'rounded-full' : undefined)}
          >
            <Quote className="h-3.5 w-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side={tooltipSide} className="text-xs">
          Эпиграф — цитата перед текстом главы
        </TooltipContent>
      </Tooltip>
    ) : null;

  // Марки, иллюстрация и эпиграф — один набор инструментов: разделять их на
  // группы в рейле значило бы спорить с тем, что действие одно и то же.
  const toolButtons = (
    <>
      {markButtons}
      {insertImageButton}
      {epigraphButton}
    </>
  );

  // На телефоне раскрытый набор шире экрана (11 марок × 44px тач-цели), поэтому
  // прокручивается только группа инструментов, а `#` остаётся на месте: иначе
  // кнопка сворачивания уезжала бы за правый край вместе с марками.
  const toolGroup = pill ? (
    <div className="flex min-w-0 max-w-[calc(100vw-4rem)] items-center gap-0.5 overflow-x-auto overscroll-x-contain scrollbar-soft">
      {toolButtons}
    </div>
  ) : (
    toolButtons
  );

  return (
    <div
      role="toolbar"
      aria-label="Форматирование текста главы"
      data-testid="format-rail"
      data-orientation={orientation}
      className={cn(
        'flex shrink-0 items-center gap-0.5',
        vertical && 'w-9 flex-col self-start py-1.5',
        orientation === 'horizontal' && 'flex-row px-1.5 py-1',
        // Пилюля: без рамки-карточки и без своей строки в раскладке — только тень,
        // поэтому она читается как плавающий инструмент поверх текста.
        pill && 'flex-row rounded-full px-0.5 py-0.5',
        // Рамка-«поле» есть только у вертикального рейла: у пилюли её заменяет
        // тень контейнера (`MobileFormatPill`).
        !pill && RAIL_FRAME,
        className
      )}
    >
      {toggleAtEnd ? (
        <>
          {toolGroup}
          {toggleButton}
        </>
      ) : (
        <>
          {toggleButton}
          {toolGroup}
        </>
      )}
    </div>
  );
};
