/**
 * Оболочка каталога: поиск → полки → список → панель описания.
 *
 * Почему одна раскладка на все пикеры: жанры, манеры книги, сущности Библии
 * и карточки Библиотеки отвечали на один вопрос («что здесь есть и что это?») и
 * рисовали его по-разному — то сеткой карточек с модалкой «Подробнее», то
 * списком с панелью, то тремя блоками подряд. Теперь раскладка одна, а строки и
 * панель рисует сам пикер: оболочка не знает ни одного доменного факта.
 *
 * Компактная плотность: вторая колонка на телефоне сжималась в 100px и съедала
 * список, поэтому панель там раскрывается **под выбранной строкой**, а не сбоку.
 * Режим решает `useUiDensity().isCompact`, а не ширина экрана: иначе раскладка
 * расходилась бы с `data-density`.
 */
import { useId, useMemo, useState, type ReactNode } from 'react';
import { Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Input } from '../ui/input';
import { ScrollToTop } from '../ui/scroll-to-top';
import { SEGMENT_ACTIVE_CLASS } from '../ui/selection';
import { useUiDensity } from '../../hooks/useUiDensity';
import { groupByFamily, matchesCatalogQuery } from './catalogSearch';
import type {
  CatalogItemBase,
  CatalogRowState,
  CatalogSearchFields,
  CatalogShelf,
} from './types';

/**
 * Широкая панель описания — только для вкладок **Библиотеки**.
 *
 * Формула: 288px (`sm:w-72`) до `lg`, 416px (`26rem`) от `lg`, 640px (`40rem`) от
 * `xl` — на рабочем широком экране панель ровно в два раза шире прежних 288px.
 * Почему не раньше `xl`: двухколоночный режим включается на 640px, и на 700px
 * широкая панель оставила бы списку ~240px, а на 1100px — меньше 340px. Пикеры в
 * диалогах живут на дефолтной ширине: там своя арифметика окна, и вырастать им
 * некуда.
 */
export const CATALOG_DETAIL_WIDTH_WIDE = 'sm:w-72 lg:w-[26rem] xl:w-[40rem]';

export interface CatalogBrowserProps<T extends CatalogItemBase> {
  /** Записи без полок — например, сущности Библии с внешним фильтром. */
  items?: readonly T[];
  /** Полки-вкладки: «Популярные» / «Все по семействам». */
  shelves?: CatalogShelf<T>[];
  /** Поля поиска. Не заданы — поиска нет (у вызывающего свой тулбар). */
  searchFields?: CatalogSearchFields<T>;
  searchPlaceholder?: string;
  searchTestId?: string;
  /** Дополнительный элемент рядом с поиском (фильтр статуса и т.п.). */
  toolbar?: ReactNode;
  /** Семейство записи — для заголовков групп внутри списка. */
  groupOf?: (item: T) => string | null | undefined;
  groupOrder?: readonly string[];
  groupFallbackLabel?: string;
  renderRow: (item: T, state: CatalogRowState) => ReactNode;
  /** Панель описания. Не задана — браузер без панели. */
  renderDetail?: (item: T) => ReactNode;
  /** Подсказка пустой панели: что произойдёт при наведении строки. */
  detailPlaceholder?: string;
  detailTestId?: string;
  /** Ширина панели описания: по умолчанию `sm:w-72`, у Библиотеки — `CATALOG_DETAIL_WIDTH_WIDE`. */
  detailClassName?: string;
  listTestId?: string;
  /**
   * Высота ступени списка и панели **одна**: у Библиотеки она своя (62vh), у
   * пикеров — 58vh. Пока высоту задавал только список, панель выше него
   * растягивала строку целиком — блок «дёргался» при наведении.
   */
  heightClass?: string;
  /** Своя плотность списка (отступы между строками). Высоту задаёт `heightClass`. */
  listClassName?: string;
  /** Свой блок пустого состояния: у вкладок свой текст и `data-testid`. */
  emptyNode?: ReactNode;
  searchAriaLabel?: string;
  loading?: boolean;
  loadingCount?: number;
  emptyText?: string;
  className?: string;
  /** Закреплённая запись (панель): контролируемый режим для внешних входов. */
  focusId?: string | null;
  onFocusChange?: (id: string | null) => void;
}

export function CatalogBrowser<T extends CatalogItemBase>({
  items,
  shelves,
  searchFields,
  searchPlaceholder = 'Поиск…',
  searchTestId,
  toolbar,
  groupOf,
  groupOrder = [],
  groupFallbackLabel = 'Свои',
  renderRow,
  renderDetail,
  detailPlaceholder,
  detailTestId,
  detailClassName = 'sm:w-72',
  listTestId,
  heightClass = 'sm:max-h-[58vh]',
  listClassName,
  emptyNode,
  searchAriaLabel = 'Поиск по каталогу',
  loading = false,
  loadingCount = 6,
  emptyText = 'Ничего не найдено — измените запрос.',
  className,
  focusId,
  onFocusChange,
}: CatalogBrowserProps<T>) {
  const [query, setQuery] = useState('');
  const [shelfId, setShelfId] = useState(shelves?.[0]?.id ?? '');
  const [innerFocusId, setInnerFocusId] = useState<string | null>(null);
  const listId = useId();
  // Одна панель, а не две копии разметки: на компактной плотности она
  // раскрывается под строкой, на полной — стоит справа. Обе сразу в DOM дали бы
  // дубли `data-testid` (и двойной рендер панели).
  //
  // Ширину экрана компонент не спрашивает: «телефон» — это плотность
  // (`utils/uiDensity.ts`), иначе раскладка расходится с `data-density`.
  const wide = !useUiDensity().isCompact;

  const activeShelf = shelves?.find(shelf => shelf.id === shelfId) ?? shelves?.[0];
  // Ссылка на набор стабильна между рендерами: `items ?? []` создавал новый
  // массив и обнулял `useMemo` отбора.
  const source = useMemo(
    () => (activeShelf ? activeShelf.items : (items ?? [])),
    [activeShelf, items]
  );

  const focusedId = focusId !== undefined ? focusId : innerFocusId;
  const setFocused = (id: string | null) => {
    if (focusId === undefined) setInnerFocusId(id);
    onFocusChange?.(id);
  };

  /**
   * База поиска.
   *
   * Без запроса показываем активную полку — полки и есть вкладки. С непустым
   * запросом ищем шире: по `items`, а если их нет — по объединению всех полок
   * (дедуп по `id`), не переключая активную. Иначе жанр, которого нет на полке
   * «Популярные», не находился вовсе: поиск честно искал внутри выбранной полки.
   */
  const searchBase = useMemo(() => {
    if (!query.trim()) return source;
    if (items?.length) return items;
    if (!shelves?.length) return source;
    const merged: T[] = [];
    const seen = new Set<string>();
    for (const shelf of shelves) {
      for (const item of shelf.items) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        merged.push(item);
      }
    }
    return merged;
  }, [query, source, items, shelves]);

  const visible = useMemo(() => {
    if (!searchFields) return searchBase;
    return searchBase.filter(item => matchesCatalogQuery(searchFields(item), query));
  }, [searchBase, searchFields, query]);

  const groups = useMemo(() => {
    if (!groupOf) return [{ label: '', items: [...visible] }];
    return groupByFamily(visible, groupOf, groupOrder, groupFallbackLabel);
  }, [visible, groupOf, groupOrder, groupFallbackLabel]);

  const focusedItem = visible.find(item => item.id === focusedId) ?? null;
  const withDetail = Boolean(renderDetail);

  return (
    <div className={cn('flex min-h-0 flex-1 flex-col gap-3', className)}>
      {(searchFields || toolbar) && (
        <div className="flex flex-wrap items-center gap-2">
          {searchFields && (
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={event => setQuery(event.target.value)}
                placeholder={searchPlaceholder}
                aria-label={searchAriaLabel}
                data-testid={searchTestId}
                className="h-9 rounded-xl pl-9 text-xs"
              />
            </div>
          )}
          {toolbar}
        </div>
      )}

      {shelves && shelves.length > 1 && (
        <div className="flex flex-wrap items-center gap-1">
          {shelves.map(shelf => (
            <button
              key={shelf.id}
              type="button"
              onClick={() => {
                setShelfId(shelf.id);
                setFocused(null);
              }}
              aria-pressed={activeShelf?.id === shelf.id}
              data-testid={shelf.testId ?? `catalog-tab-${shelf.id}`}
              className={cn(
                'rounded-xl px-2.5 py-1 text-2xs font-semibold transition-colors',
                activeShelf?.id === shelf.id
                  ? SEGMENT_ACTIVE_CLASS
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {shelf.label}
            </button>
          ))}
        </div>
      )}

      <div className={cn('flex min-h-0 flex-1 gap-0', withDetail && wide && 'sm:flex-row')}>
        <div
          id={listId}
          data-testid={listTestId}
          className={cn(
            'min-h-0 flex-1 space-y-3 overflow-y-auto pr-0 scrollbar-soft',
            withDetail && wide && heightClass,
            withDetail && wide && 'sm:pr-3',
            listClassName
          )}
        >
          {loading ? (
            <div className="space-y-2">
              {Array.from({ length: loadingCount }).map((_, index) => (
                <div
                  key={index}
                  className="h-10 animate-pulse rounded-xl bg-zinc-100/70 dark:bg-zinc-800/60"
                />
              ))}
            </div>
          ) : visible.length === 0 ? (
            emptyNode ?? <p className="py-8 text-center text-xs text-muted-foreground">{emptyText}</p>
          ) : (
            groups.map(group => (
              <div key={group.label || 'all'} className="space-y-1">
                {group.label && (
                  <div className="flex items-center gap-2 pt-1">
                    <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {group.label}
                    </span>
                    <div className="h-px flex-1 bg-zinc-200/70 dark:bg-zinc-800/70" />
                  </div>
                )}
                {group.items.map(item => {
                  const focused = item.id === focusedId;
                  return (
                    <div key={item.id} className="space-y-1">
                      <div
                        // Наведение — только в режиме колонки (полная плотность):
                        // там панель стоит справа и список не двигается. На
                        // компактной она раскрывается под строкой, поэтому
                        // наведение (и тап по строке) прыгали списком под пальцем.
                        onMouseEnter={() => wide && setFocused(item.id)}
                        // Фокус **клавиатуры** панель открывает; фокус от клика
                        // мышью — нет: клик по строке делает выбор, а «что я
                        // сейчас читаю» задаёт кнопка ⓘ или наведение.
                        onFocusCapture={event => {
                          const target = event.target as HTMLElement;
                          if (target.matches(':focus-visible')) setFocused(item.id);
                        }}
                      >
                        {renderRow(item, { focused, onFocus: () => setFocused(item.id) })}
                      </div>
                      {/* На компактной плотности панель не вторая колонка, а раскрытие под строкой. */}
                      {focused && withDetail && !wide && (
                        <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-800/40">
                          {renderDetail?.(item)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))
          )}
          {/* Кнопка «наверх» — последним ребёнком списка: `sticky` держит её у
              нижней кромки прокрутки, а не у угла окна. */}
          <ScrollToTop label="К началу списка" />
        </div>

        {withDetail && wide && (
          <aside
            data-testid={detailTestId}
            // Панель — та же высота, что у списка, и своя прокрутка: длинное
            // описание больше не растягивает блок и не сдвигает строки при
            // наведении на следующую запись.
            className={cn(
              'shrink-0 border-zinc-200/80 dark:border-zinc-800 sm:overflow-y-auto sm:scrollbar-soft sm:border-l sm:pl-3',
              heightClass,
              detailClassName
            )}
          >
            {focusedItem ? (
              renderDetail?.(focusedItem)
            ) : (
              <p className="text-2xs leading-snug text-muted-foreground">
                {detailPlaceholder ?? 'Наведите запись, чтобы прочитать подробности.'}
              </p>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
