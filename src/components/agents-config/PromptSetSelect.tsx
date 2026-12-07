import type { FC } from 'react';
import { cn } from '@/lib/utils';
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
  GENRE_SET_IDS,
  PROMPT_SET_GROUPS,
  PROMPT_SET_LABELS,
  type PromptSetId,
} from '../../agents/prompts/sets/types';

/**
 * Селект «Сменить набор» — один на мастер книги и «Детали → Агенты».
 *
 * Почему общий контрол: «Набор промптов» мастера и строка «Набор этой книги»
 * рисовали одну и ту же пару «имя + селект `Сменить`» двумя реализациями, и они
 * уже разошлись составом (в одной были группы, в другой — подряд). Пишет ли
 * выбор в книгу — решает вызывающий: мастер держит переопределение до создания,
 * «Детали» пишут в документ.
 *
 * Подпись триггера — глагол («Сменить»), а не значение: значение уже напечатано
 * сводкой плитки (мастер) или строкой (детали), и второй копии одного факта нет.
 */
export const PromptSetSelect: FC<{
  value: PromptSetId;
  onChange: (setId: PromptSetId) => void;
  ariaLabel: string;
  testId?: string;
  className?: string;
}> = ({ value, onChange, ariaLabel, testId, className }) => (
  <Select value={value} onValueChange={next => onChange(next as PromptSetId)}>
    <SelectTrigger
      data-testid={testId}
      aria-label={ariaLabel}
      className={cn('h-7 w-40 rounded-lg text-2xs', className)}
    >
      <SelectValue>Сменить</SelectValue>
    </SelectTrigger>
    <SelectContent className="rounded-xl">
      <SelectGroup>
        <SelectLabel className="text-2xs uppercase tracking-wider text-muted-foreground">
          Жанровые наборы
        </SelectLabel>
        {GENRE_SET_IDS.filter(id => PROMPT_SET_GROUPS[id] === 'genre').map(id => (
          <SelectItem key={id} value={id} className="text-xs">
            {PROMPT_SET_LABELS[id]}
          </SelectItem>
        ))}
      </SelectGroup>
      <SelectSeparator />
      <SelectItem value="base" className="text-xs">
        {PROMPT_SET_LABELS.base}
      </SelectItem>
    </SelectContent>
  </Select>
);
