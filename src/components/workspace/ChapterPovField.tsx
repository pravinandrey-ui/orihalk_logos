import React, { useId } from 'react';
import { Eye } from 'lucide-react';
import type { Book, Chapter } from '../../types/book';
import { useBookStore } from '../../stores/useBookStore';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';

interface ChapterPovFieldProps {
  book: Book;
  chapter: Chapter;
}

/** Значение «фокал не задан»: Radix не принимает пустую строку как `value` item. */
const THIRD_PERSON = 'third-person';

/**
 * Пункт списка без пустого места под галочку.
 *
 * В общем `ui/select.tsx` у пункта `pl-8`, а галочка стоит `left-2`: в колонке
 * 250–344px это 2rem текста «в никуда». Здесь отступы переопределены локально
 * (общий селект не трогаем — его геометрию проверяют другие экраны), а галочка
 * переезжает вправо, где её и ждут.
 */
const POV_ITEM_CLASS = 'pl-3 pr-8 [&>span:first-child]:left-auto [&>span:first-child]:right-2';

/**
 * Точка зрения главы — структурная настройка, а не ежедневное действие.
 *
 * Поэтому селект живёт в «Плане и ориентирах» и только в экспертном режиме:
 * он не правит текст, он задаёт **ограничение** текста, и в простом режиме
 * автору достаточно того, что писатель держит фокал по умолчанию.
 *
 * Значение — имя персонажа Библии, а не id: `Chapter.pov` попадает в промпт
 * как текст, и переименование персонажа не должно оставлять «висячий» id.
 */
export const ChapterPovField: React.FC<ChapterPovFieldProps> = ({ book, chapter }) => {
  const setChapterPov = useBookStore(state => state.setChapterPov);
  const selectId = useId();

  const characters = (book.entities?.characters ?? [])
    .filter(character => character.name?.trim())
    .map(character => character.name.trim());
  // Текущий фокал может быть уже удалён из Библии — показываем его как есть,
  // иначе селект молча показал бы «третье лицо» и стёр выбор при следующей правке.
  const current = chapter.pov?.trim() || '';
  const options = current && !characters.includes(current) ? [current, ...characters] : characters;

  return (
    // Две строки: подпись сверху, селект на всю ширину. В колонке 250–344px
    // «иконка + подпись + поле в строку» оставляли полю ~60% ширины, и длинное
    // имя персонажа обрезалось.
    <div className="space-y-1.5 rounded-2xl border border-zinc-200/80 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/60">
      <div className="flex items-center gap-1.5">
        <Eye className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <label
          htmlFor={selectId}
          className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground"
        >
          Точка зрения
        </label>
      </div>
      <Select
        value={current || THIRD_PERSON}
        onValueChange={value => setChapterPov(chapter.id, value === THIRD_PERSON ? '' : value)}
      >
        <SelectTrigger
          id={selectId}
          data-testid="chapter-pov"
          className="h-8 w-full rounded-xl text-xs"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="rounded-xl">
          <SelectItem value={THIRD_PERSON} className={POV_ITEM_CLASS}>
            Третье лицо
          </SelectItem>
          {options.map(name => (
            <SelectItem key={name} value={name} className={POV_ITEM_CLASS}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
};
