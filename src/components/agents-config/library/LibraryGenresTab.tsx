import React, { useMemo, useState } from 'react';
import { GenreRow } from './types';
import { useLibraryStore } from '../../../stores/useLibraryStore';
import { useGenreInfo } from '../../../hooks/useGenreInfo';
import { CATALOG_DETAIL_WIDTH_WIDE, CatalogBrowser } from '../../pickers/CatalogBrowser';
import type { CatalogItemBase } from '../../pickers/types';
import { Button } from '../../ui/button';
import { EmptyBlock } from '../../ui/empty-row';
import { Badge } from '../../ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import { selectableChipClass } from '../../ui/selection';
import {
  CheckSquare,
  Eye,
  EyeOff,
  Flame,
  Plus,
  Square,
  Tag,
  Trash2,
} from 'lucide-react';
import { showError, showSuccess } from '../../../utils/toast';
import { askConfirm } from '../../../utils/confirmAction';
import { cn } from '@/lib/utils';
import { applyGenreBulkAction } from './bulkActions';
import { GenreEnrichmentDialog } from './GenreEnrichmentDialog';
import { LibraryToolbar } from './LibraryToolbar';
import { GenreCreateDialog } from './GenreCreateDialog';
import { useGenreViewPrefs, sortGenreRows, type GenreSort } from './useLibraryViewPrefs';
import { POPULAR_GENRES } from '../../../data/genreCatalogue';
import { LibraryRow } from './LibraryRow';
import { LibraryDetailActions } from './LibraryDetailActions';
import { DetailChips, DetailField, DetailFields } from '../../ui/detailFields';
import type { LibraryRowAction } from './libraryActions';
import { useLibrarySelection } from './selection';

type GenreFilter = 'all' | 'popular' | 'custom' | 'hidden';

const FILTERS: Array<{ id: GenreFilter; label: string }> = [
  { id: 'all', label: 'Все жанры' },
  { id: 'popular', label: 'Популярные' },
  { id: 'custom', label: 'Свои' },
  { id: 'hidden', label: 'Скрытые' },
];

const SORTS: Array<{ id: GenreSort; label: string }> = [
  { id: 'name', label: 'По имени' },
  { id: 'popular', label: 'Полка сверху' },
  { id: 'changed', label: 'По правкам' },
];

/** Запись каталога жанров: строка + поля, которые оболочке не нужны. */
interface GenreItem extends CatalogItemBase {
  row: GenreRow;
}

/**
 * Жанры: тот же каталог, что и весь остальной интерфейс — фильтры сверху, список
 * слева, описание справа.
 *
 * Сетка карточек убрана: у канонического жанра есть имя, семейство, описание,
 * ориентиры и синонимы, и всё это читается в панели — карточке приходилось
 * обрезать описание до трёх строк. Действия (обогатить, в полку, скрыть, удалить
 * свой) остались **в строке**: обогащение — то, ради чего сюда заходят.
 *
 * Чекбоксов нет до нажатия «Выбрать»: режим выбора — отдельное состояние сессии,
 * и в нём массовые операции работают как раньше (`bulkActions`, одна запись
 * оверлея, «Отменить» возвращает всю пачку).
 */
export const LibraryGenresTab: React.FC<{
  rows: GenreRow[];
  loading: boolean;
  onEnrich: (genre: string) => void;
}> = ({ rows, loading, onEnrich }) => {
  const [view, updateView] = useGenreViewPrefs();
  const selection = useLibrarySelection('genres');
  const [enrichOpen, setEnrichOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  const applyOverlay = useLibraryStore(state => state.applyOverlay);
  const setGenreHidden = useLibraryStore(state => state.setGenreHidden);
  const togglePopularGenre = useLibraryStore(state => state.togglePopularGenre);
  const removeCustomGenre = useLibraryStore(state => state.removeCustomGenre);
  const removeGenreDetails = useLibraryStore(state => state.removeGenreDetails);
  const genreInfo = useGenreInfo();

  const visible = useMemo(() => {
    const q = view.query.trim().toLowerCase();
    const filtered = rows.filter(row => {
      if (view.onlyChanged && !row.custom && !row.hasDetails && !row.hidden) return false;
      if (q) {
        const info = genreInfo(row.name);
        const haystack = [
          row.name,
          info?.description ?? '',
          info?.family ?? '',
          ...(info?.landmarks ?? []),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      if (view.filter === 'popular' && !row.popular) return false;
      if (view.filter === 'custom' && !row.custom) return false;
      if (view.filter === 'hidden' && !row.hidden) return false;
      return true;
    });
    return sortGenreRows(filtered, view.sort);
  }, [rows, view, genreInfo]);

  const items = useMemo<GenreItem[]>(
    () =>
      visible.map(row => ({
        id: row.name,
        label: row.name,
        row,
      })),
    [visible]
  );

  const visibleNames = useMemo(() => visible.map(row => row.name), [visible]);

  const runBulk = (action: Parameters<typeof applyGenreBulkAction>[3], label: string) => {
    const outcome = applyGenreBulkAction(
      useLibraryStore.getState().overlay,
      rows,
      selection.selected,
      action,
      POPULAR_GENRES
    );
    if (outcome.changed === 0) {
      showError(
        outcome.skipped > 0
          ? `Нечего менять: ${outcome.skipped} записей не подходят под действие`
          : 'Ничего не изменилось'
      );
      return;
    }
    applyOverlay(outcome.overlay);
    selection.deselectAll();
    showSuccess(
      outcome.skipped > 0
        ? `${label}: ${outcome.changed}. Пропущено: ${outcome.skipped}`
        : `${label}: ${outcome.changed}`
    );
  };

  const removeSelected = async () => {
    const ok = await askConfirm({
      title: `Удалить свои жанры: ${selection.selected.size}?`,
      description: 'Встроенные жанры остаются — удаляются только ваши записи.',
      danger: true,
    });
    if (!ok) return;
    runBulk({ kind: 'remove' }, 'Удалено');
  };

  const popularCount = rows.filter(row => row.popular).length;
  const detailCount = rows.filter(row => row.hasDetails).length;
  const hiddenCount = rows.filter(row => row.hidden).length;

  const actionsFor = (row: GenreRow): LibraryRowAction[] => {
    const actions: LibraryRowAction[] = [
      {
        id: 'enrich',
        testId: `library-genre-enrich-${row.name}`,
        onClick: () => onEnrich(row.name),
      },
      {
        id: 'popular',
        label: row.popular ? 'Убрать из полки «Популярные»' : 'В полку «Популярные»',
        pressed: row.popular,
        onClick: () => togglePopularGenre(row.name),
      },
    ];
    if (row.hasDetails && !row.custom) {
      actions.push({
        id: 'reset',
        testId: `library-genre-reset-${row.name}`,
        onClick: () => {
          removeGenreDetails(row.name);
          showSuccess(`Правки жанра «${row.name}» сброшены`);
        },
      });
    }
    actions.push({
      id: 'hide',
      label: row.hidden ? 'Показать' : 'Скрыть',
      icon: row.hidden ? Eye : EyeOff,
      pressed: row.hidden,
      onClick: () => setGenreHidden(row.name, !row.hidden),
    });
    if (row.custom) {
      actions.push({
        id: 'delete',
        label: 'Удалить жанр',
        onClick: () => {
          removeCustomGenre(row.name);
          showSuccess(`Жанр «${row.name}» удалён`);
        },
      });
    }
    return actions;
  };

  return (
    <div className="space-y-4">
      <LibraryToolbar
        query={view.query}
        onQuery={query => updateView({ query })}
        placeholder="Поиск по жанру, описанию, ориентиру"
        filters={
          <>
            <Select
              value={view.filter}
              onValueChange={filter => updateView({ filter: filter as GenreFilter })}
            >
              <SelectTrigger data-testid="library-genres-filter" className="h-9 rounded-xl text-xs sm:w-40">
                <SelectValue placeholder="Фильтр" />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                {FILTERS.map(item => (
                  <SelectItem key={item.id} value={item.id} className="text-xs">
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={view.sort} onValueChange={sort => updateView({ sort: sort as GenreSort })}>
              <SelectTrigger data-testid="library-genres-sort" className="h-9 rounded-xl text-xs sm:w-44">
                <SelectValue placeholder="Сортировка" />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                {SORTS.map(item => (
                  <SelectItem key={item.id} value={item.id} className="text-xs">
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        }
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => updateView({ onlyChanged: !view.onlyChanged })}
              aria-pressed={view.onlyChanged}
              data-testid="library-genres-only-changed"
              className={cn('gap-1.5 rounded-xl text-xs', selectableChipClass(view.onlyChanged))}
            >
              <Tag className="h-3.5 w-3.5" /> Только изменённые
            </Button>
            <Button
              onClick={() => setCreateOpen(true)}
              data-testid="library-genres-create"
              className="gap-1.5 rounded-xl text-xs"
            >
              <Plus className="h-3.5 w-3.5" /> Добавить жанр
            </Button>
            <Button
              variant="outline"
              onClick={() => (selection.selectMode ? selection.exit() : selection.enter())}
              aria-pressed={selection.selectMode}
              data-testid={
                selection.selectMode ? 'library-genres-select-done' : 'library-genres-select-mode'
              }
              className={cn('gap-1.5 rounded-xl text-xs', selectableChipClass(selection.selectMode))}
            >
              <CheckSquare className="h-3.5 w-3.5" />
              {selection.selectMode ? 'Готово' : 'Выбрать'}
            </Button>
          </>
        }
      />

      {/* Массовые операции — только в режиме выбора: до «Выбрать» их не существует. */}
      {selection.selectMode && (
        <div
          data-testid="library-genres-bulk-bar"
          className="flex flex-col gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-2.5 text-xs shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60 lg:flex-row lg:items-center lg:justify-between"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-1.5 font-semibold text-primary">
              <CheckSquare className="h-3.5 w-3.5" />
              <span data-testid="library-genres-selected-count">
                выбрано: {selection.selected.size}
              </span>
            </span>
            <button
              type="button"
              onClick={selection.deselectAll}
              className="flex items-center gap-1.5 rounded-lg px-2 py-1 font-semibold text-muted-foreground hover:text-zinc-900 dark:text-muted-foreground dark:hover:text-zinc-100"
            >
              <Square className="h-3.5 w-3.5" /> Снять
            </button>
            <button
              type="button"
              onClick={() => selection.selectAll(visibleNames)}
              data-testid="library-genres-select-all"
              className="flex items-center gap-1.5 rounded-lg px-2 py-1 font-semibold text-zinc-600 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-zinc-50"
            >
              <CheckSquare className="h-3.5 w-3.5" /> Выбрать все
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              disabled={selection.selected.size === 0}
              onClick={() => runBulk({ kind: 'hide' }, 'Скрыто')}
              className="h-7 rounded-lg text-2xs"
            >
              <EyeOff className="h-3.5 w-3.5" /> Скрыть
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={selection.selected.size === 0}
              onClick={() => runBulk({ kind: 'show' }, 'Возвращено')}
              className="h-7 rounded-lg text-2xs"
            >
              <Eye className="h-3.5 w-3.5" /> Показать
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={selection.selected.size === 0}
              onClick={() => runBulk({ kind: 'popular', popular: true }, 'В полке')}
              className="h-7 rounded-lg text-2xs"
            >
              <Flame className="h-3.5 w-3.5" /> В «Популярные»
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={selection.selected.size === 0}
              onClick={() => runBulk({ kind: 'popular', popular: false }, 'Убрано из полки')}
              className="h-7 rounded-lg text-2xs"
            >
              Из полки
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={selection.selected.size === 0}
              onClick={() => void removeSelected()}
              className="h-7 gap-1 rounded-lg text-2xs text-danger hover:text-danger"
            >
              <Trash2 className="h-3.5 w-3.5" /> Удалить свои
            </Button>
          </div>
        </div>
      )}

      <CatalogBrowser<GenreItem>
        items={items}
        loading={loading}
        listTestId="library-genres-list"
        detailTestId="library-genre-detail"
        detailClassName={CATALOG_DETAIL_WIDTH_WIDE}
        heightClass="sm:max-h-[60vh]"
        listClassName="space-y-1"
        detailPlaceholder="Наведите строку — описание, ориентиры и синонимы появятся здесь."
        emptyNode={
          <EmptyBlock
            testId="library-genres-empty"
            title="Жанров нет"
            hint="Измените фильтр или добавьте свой жанр — он попадёт в пикер жанров книги."
          />
        }
        renderRow={(item, state) => {
          const row = item.row;
          const info = genreInfo(row.name);
          return (
            <LibraryRow
              testId={`library-genre-${row.name}`}
              rowTestId={`library-genre-row-${row.name}`}
              selectLabel={`Выбрать «${row.name}»`}
              selectTestId={`library-genre-select-${row.name}`}
              selectMode={selection.selectMode}
              selected={selection.selected.has(row.name)}
              onSelect={() => selection.toggle(row.name)}
              focused={state.focused}
              onOpen={state.onFocus}
              hidden={row.hidden}
              title={row.name}
              badges={
                <>
                  {info && (
                    <Badge variant="neutral" size="sm" className="uppercase tracking-wide">
                      {info.family}
                    </Badge>
                  )}
                  {row.hasDetails && !row.custom && (
                    <Badge
                      variant="success"
                      size="sm"
                      data-testid={`library-genre-enriched-${row.name}`}
                    >
                      Обогащён
                    </Badge>
                  )}
                  {row.custom && (
                    <Badge variant="accent" size="sm">
                      Свой
                    </Badge>
                  )}
                  {row.hidden && (
                    <Badge variant="muted" size="sm">
                      Скрыт
                    </Badge>
                  )}
                </>
              }
              hint={
                info?.description || 'Описания пока нет — его можно добавить в Библиотеке'
              }
            />
          );
        }}
        renderDetail={item => {
          const row = item.row;
          const info = genreInfo(row.name);
          return (
            <div className="space-y-2" data-testid="library-genre-detail-body">
              {/* Имя печатает строка списка: в панели оно нужно от `sm`, где
                  панель стоит отдельной колонкой. */}
              <div className="hidden flex-wrap items-center gap-1.5 sm:flex">
                <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                  {row.name}
                </span>
                {row.popular && (
                  <Badge variant="warning" size="sm">
                    в полке
                  </Badge>
                )}
              </div>
              <DetailFields>
                {info && <DetailField label="Семейство">{info.family}</DetailField>}
                {info && info.landmarks.length > 0 && (
                  <DetailField label="Ориентиры">
                    <DetailChips items={info.landmarks} />
                  </DetailField>
                )}
                {info && info.aliases.length > 0 && (
                  <DetailField label="Синонимы">
                    <DetailChips items={info.aliases} />
                  </DetailField>
                )}
                <DetailField label="Описание">
                  {info?.description || 'Описания пока нет — его можно добавить в Библиотеке'}
                </DetailField>
              </DetailFields>
              <p className="text-2xs leading-snug text-muted-foreground">
                Правки хранятся в вашей Библиотеке.
              </p>
              <LibraryDetailActions actions={actionsFor(row)} />
            </div>
          );
        }}
      />

      <div className="flex flex-wrap items-center gap-2 text-2xs text-muted-foreground">
        <span data-testid="library-genres-summary">
          Показано {visible.length} из {rows.length} · в полке «Популярные»: {popularCount} ·
          обогащено: {detailCount} · скрыто: {hiddenCount}
        </span>
        <span>· стилевые приёмы (ирония, гротеск) сюда не входят — это не жанры</span>
      </div>

      <GenreCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onRequestImport={() => setEnrichOpen(true)}
        knownGenres={rows.map(row => row.name)}
      />

      <GenreEnrichmentDialog
        open={enrichOpen}
        onOpenChange={setEnrichOpen}
        knownGenres={rows.map(row => row.name)}
      />
    </div>
  );
};
