import React from 'react';
import type { AgentConfig } from '../../types/agent';
import { Badge } from '../ui/badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { selectableCardClass, focusRingClass } from '../ui/selection';
import { Sparkles } from 'lucide-react';
import { JSON_FORMAT_HINT } from './AgentInputModeHint';
import { iconForAgent } from './agentIcons';

export interface AgentTileProps {
  agent: AgentConfig;
  selected: boolean;
  /** Промпт агента переопределён под открытую книгу. */
  adapted: boolean;
  /**
   * Бейдж «служебный». Внутри группы «Служебные» он не нужен — группа уже это
   * сказала, — а вот в общем списке он различает тех-агента и члена команды.
   */
  showServiceBadge?: boolean;
  onSelect: () => void;
}

/**
 * Плитка агента среднего размера — `min-h-[7rem]`, от двух до трёх в ряд.
 *
 * Плоская строка `p-3` в узкой колонке показывала только имя и метки: описания
 * агента не было видно вовсе, а по имени «Метаданные импортированной книги»
 * трудно вспомнить, что он делает. Плитка добавляет описание двумя строками, а
 * метки уносит вниз — имя занимает свою строку (до двух) и не ужимается до
 * «Адап…».
 *
 * Глиф в строке имени приходит из `agentIcons`: у служебных агентов он уже был
 * в «Пайплайнах», и расхождение «одна запись выглядит по-разному в двух местах»
 * — дефект, а не экономия. Глиф нейтральный: состояние выбора даёт рамка
 * (`selectableCardClass`, без `border-l-4`, иначе в плотной сетке выбранная
 * плитка сдвигала бы содержимое на 3px).
 */
export const AgentTile: React.FC<AgentTileProps> = ({
  agent,
  selected,
  adapted,
  showServiceBadge = false,
  onSelect,
}) => {
  const Glyph = iconForAgent(agent.id);

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      // Роль — подпись для наведения и для редактора, а не вторая строка
      // описания: в плитке `min-h-[7rem]` она обрезалась до «Глубокий
      // драматургический анализ и …» и спорила с описанием.
      title={agent.role || agent.description}
      data-testid={`agent-row-${agent.id}`}
      className={[
        'flex min-h-[7rem] min-w-0 flex-col gap-1 rounded-2xl border p-3 text-left transition-colors',
        focusRingClass,
        selectableCardClass(selected),
      ].join(' ')}
    >
      <span className="flex min-w-0 items-start gap-1.5">
        <Glyph aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span
          data-testid={`agent-row-name-${agent.id}`}
          className="line-clamp-2 block min-w-0 flex-1 break-words text-xs font-semibold leading-snug text-zinc-900 dark:text-zinc-100"
        >
          {agent.name}
        </span>
      </span>
      <span
        data-testid={`agent-tile-description-${agent.id}`}
        className="line-clamp-2 block w-full text-2xs leading-relaxed text-muted-foreground"
      >
        {agent.description}
      </span>

      <span
        data-testid={`agent-row-meta-${agent.id}`}
        className="mt-auto flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 pt-1"
      >
        {/* Формат ответа — главная техническая метка: от неё зависит, ждать ли
            JSON-схему. Подсказка объясняет последствие. */}
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex shrink-0">
              <Badge variant="muted" size="sm">
                {agent.responseFormat.toUpperCase()}
              </Badge>
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" className="max-w-[220px] text-xs">
            {agent.responseFormat === 'json'
              ? JSON_FORMAT_HINT
              : 'Свободный художественный текст'}
          </TooltipContent>
        </Tooltip>
        {showServiceBadge && agent.meta && (
          <Badge variant="neutral" size="sm" className="shrink-0">
            служебный
          </Badge>
        )}
        {!agent.builtIn && (
          <Badge variant="neutral" size="sm" className="shrink-0">
            свой
          </Badge>
        )}
        {adapted && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex shrink-0">
                <Badge variant="accent" size="sm" className="gap-0.5">
                  <Sparkles className="h-2.5 w-2.5" /> адаптирован
                </Badge>
              </span>
            </TooltipTrigger>
            <TooltipContent side="top" className="max-w-[220px] text-xs">
              Системный промпт адаптирован под открытую книгу
            </TooltipContent>
          </Tooltip>
        )}
      </span>
    </button>
  );
};
