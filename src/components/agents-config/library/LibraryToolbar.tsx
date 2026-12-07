import React from 'react';
import { Search } from 'lucide-react';
import { Input } from '../../ui/input';

/**
 * Одна геометрия тулбара на все под-вкладки Библиотеки.
 *
 * Поиск — первым и никогда не уже читаемого минимума: на узком экране он
 * занимает строку целиком, на широком — `lg:min-w-[15rem]`. Фильтры
 * (селекты/чипсы) идут в той же левой группе, действия («Добавить», импорт) —
 * справа, поэтому строки «Манеры» и «Жанры» выглядят одинаково.
 */
export const LibraryToolbar: React.FC<{
  query: string;
  onQuery: (value: string) => void;
  placeholder: string;
  /** Фильтры и сортировки: селекты, чипсы состояния. */
  filters?: React.ReactNode;
  /** Правая группа: главное действие и иконки. */
  actions?: React.ReactNode;
}> = ({ query, onQuery, placeholder, filters, actions }) => (
  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
    <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center">
      <div className="relative min-w-0 flex-1 sm:max-w-xs lg:min-w-[15rem]">
        <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
        <Input
          value={query}
          onChange={event => onQuery(event.target.value)}
          placeholder={placeholder}
          className="h-9 rounded-xl pl-8 text-xs"
        />
      </div>
      {filters}
    </div>

    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);
