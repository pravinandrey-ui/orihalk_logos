/**
 * Строка инструментов шага «Главы», вид «Текст»: счётчики, поиск, прыжок.
 *
 * Вынесена из редактора не ради красоты: без неё `ManuscriptMarkupEditor`
 * перерастает бюджет файла, а поиск и прыжок — самостоятельная задача, которая
 * не знает ни про строки, ни про стили абзацев.
 */
import React from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { ParsedChapter } from '../../../utils/manuscriptImport/types';
import { matchLabel } from '../../../utils/textSearch';
import { MarkupSearch } from './MarkupSearch';

interface MarkupToolbarProps {
  chaptersCount: number;
  paragraphsCount: number;
  query: string;
  onQuery: (value: string) => void;
  matches: number;
  activeMatch: number;
  onPrev: () => void;
  onNext: () => void;
  jumpValue: number;
  chapters: ParsedChapter[];
  onJump: (value: string) => void;
}

export const MarkupToolbar: React.FC<MarkupToolbarProps> = ({
  chaptersCount,
  paragraphsCount,
  query,
  onQuery,
  matches,
  activeMatch,
  onPrev,
  onNext,
  jumpValue,
  chapters,
  onJump,
}) => (
  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-zinc-50/80 px-3 py-1.5 text-2xs text-muted-foreground dark:bg-zinc-900/50">
    <span>
      глав: <span className="font-semibold text-zinc-700 dark:text-zinc-200">{chaptersCount}</span>
    </span>
    <span>
      Абзацев: <span className="font-semibold text-zinc-700 dark:text-zinc-200">{paragraphsCount}</span>
    </span>
    <MarkupSearch
      value={query}
      onChange={onQuery}
      label={matchLabel(activeMatch + 1, matches)}
      hasMatches={matches > 0}
      onPrev={onPrev}
      onNext={onNext}
      className="ml-auto w-full max-w-[240px]"
      placeholder="Искать в тексте главы"
    />
    <span className="flex items-center gap-1.5">
      <span>К главе:</span>
      <Select value={String(jumpValue)} onValueChange={onJump}>
        <SelectTrigger
          aria-label="Прыжок к главе"
          data-testid="book-import-markup-jump"
          className="h-7 w-48 rounded-lg text-2xs"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-h-72 rounded-xl">
          <SelectItem value="0" className="text-2xs">
            — не выбрано —
          </SelectItem>
          {chapters.map((chapter, index) => (
            <SelectItem key={index} value={String(index + 1)} className="text-2xs">
              {index + 1}. {chapter.title}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </span>
  </div>
);
