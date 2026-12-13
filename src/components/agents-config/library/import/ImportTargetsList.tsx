import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { CatalogBrowser } from '../../../pickers/CatalogBrowser';
import { Input } from '../../../ui/input';
import { LibraryRow } from '../LibraryRow';
import type { ImportTargetItem } from './types';

/**
 * Цели обогащения: тот же каталог, что и в Библиотеке, но компактнее.
 *
 * Слева список с чекбоксами и поиском, справа — панель: что это за запись
 * **сейчас** (описание жанра, манера автора, операторы пресета). Панель читается
 * по делу: цель — это не имя в чекбоксе, а запись, которую модель обогатит.
 *
 * Поиск живёт здесь, а не в оболочке: цель из контекста (пришли из строки
 * «Детектива») обязана оставаться в списке даже когда запрос её не матчит —
 * иначе отмеченная цель молча исчезает из виду.
 */
export const ImportTargetsList: React.FC<{
  items: ImportTargetItem[];
  selected: string[];
  onToggle: (name: string) => void;
  /** Панель: текущее содержимое записи глазами Библиотеки. */
  renderDetail?: (name: string) => React.ReactNode;
  emptyText?: string;
}> = ({ items, selected, onToggle, renderDetail, emptyText = 'Записей нет — сначала создайте их.' }) => {
  const [query, setQuery] = useState('');
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const needle = query.trim().toLowerCase();

  const visible = useMemo(
    () =>
      items.filter(item => {
        // Цель из контекста не теряется из-за поиска.
        if (selectedSet.has(item.id)) return true;
        if (!needle) return true;
        return (
          item.label.toLowerCase().includes(needle) ||
          (item.hint ?? '').toLowerCase().includes(needle)
        );
      }),
    [items, needle, selectedSet]
  );

  return (
    <CatalogBrowser<ImportTargetItem>
      items={visible}
      toolbar={
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Поиск цели"
            aria-label="Поиск цели"
            data-testid="library-import-target-search"
            className="h-8 rounded-xl pl-8 text-xs"
          />
        </div>
      }
      listTestId="library-import-targets-list"
      detailTestId="library-import-target-detail"
      listClassName="space-y-1 sm:max-h-56"
      detailPlaceholder="Наведите цель, чтобы увидеть, что у записи уже есть."
      emptyText={emptyText}
      renderRow={(item, state) => (
        <LibraryRow
          testId={`library-import-target-${item.id}`}
          rowTestId={`library-import-target-row-${item.id}`}
          selectLabel={`Отметить цель «${item.label}»`}
          selectMode
          selected={selectedSet.has(item.id)}
          onSelect={() => onToggle(item.id)}
          focused={state.focused}
          onOpen={state.onFocus}
          title={item.label}
          hint={item.hint}
        />
      )}
      renderDetail={item =>
        renderDetail ? (
          renderDetail(item.id)
        ) : (
          <p className="text-2xs leading-snug text-muted-foreground">{item.hint || item.label}</p>
        )
      }
    />
  );
};
