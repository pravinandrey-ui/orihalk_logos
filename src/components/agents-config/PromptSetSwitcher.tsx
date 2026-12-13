import React from 'react';
import { Layers } from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '../ui/select';
import {
  PROMPT_SET_GROUPS,
  PROMPT_SET_IDS,
  PROMPT_SET_LABELS,
  type PromptSetId,
} from '../../agents/prompts/sets/types';

/**
 * Переключатель набора промптов в «Деталях → Агенты».
 *
 * Меняет только то, **что вы редактируете**: правки наборов не пересекаются,
 * потому что у каждого набора своё хранилище конфигов. Набор, на котором
 * работает книга, — отдельный раздел (`BookPromptSetSection`), и это запись в
 * документ, а не просмотр.
 *
 * Заголовок называет раздел (`text-xs font-semibold`), а сноска объясняет
 * последствие переключения: в «Деталях» имя под-вкладки печатает вкладка, и
 * второй заголовок того же размера спорил бы с ней.
 */
export const PromptSetSwitcher: React.FC<{
  promptSet: PromptSetId;
  onChange: (setId: PromptSetId) => void;
}> = ({ promptSet, onChange }) => (
  <div className="space-y-1.5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-100">
        <Layers className="h-3.5 w-3.5 shrink-0 text-primary" />
        Набор, который я редактирую
      </span>
      <Select value={promptSet} onValueChange={value => onChange(value as PromptSetId)}>
        <SelectTrigger
          data-testid="agent-prompt-set"
          aria-label="Набор, который я редактирую"
          className="h-8 w-full rounded-lg text-xs sm:w-72"
        >
          <SelectValue />
        </SelectTrigger>
      <SelectContent className="rounded-xl">
        <SelectGroup>
          <SelectLabel className="text-2xs uppercase tracking-wider text-muted-foreground">
            Типы произведения
          </SelectLabel>
          {PROMPT_SET_IDS.filter(id => PROMPT_SET_GROUPS[id] === 'type').map(id => (
            <SelectItem key={id} value={id} className="text-xs">
              {PROMPT_SET_LABELS[id]}
            </SelectItem>
          ))}
        </SelectGroup>
        <SelectSeparator />
        <SelectGroup>
          <SelectLabel className="text-2xs uppercase tracking-wider text-muted-foreground">
            Жанровые наборы
          </SelectLabel>
          {PROMPT_SET_IDS.filter(id => PROMPT_SET_GROUPS[id] === 'genre').map(id => (
            <SelectItem key={id} value={id} className="text-xs">
              {PROMPT_SET_LABELS[id]}
            </SelectItem>
          ))}
        </SelectGroup>
        </SelectContent>
      </Select>
    </div>
    <p className="text-2xs leading-snug text-muted-foreground">
      Правки хранятся в наборе и не пересекаются: переключение меняет только то, что вы
      редактируете.
    </p>
  </div>
);
