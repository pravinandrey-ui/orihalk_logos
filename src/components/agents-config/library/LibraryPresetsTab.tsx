import React, { useMemo, useState } from 'react';
import type { AuthorStylePreset } from '../../../data/schemas';
import type { GenreStylePreset } from '../../../data/genreStylePresets';
import { useLibraryStore } from '../../../stores/useLibraryStore';
import { useBookStore } from '../../../stores/useBookStore';
import { useStylePresets } from '../../../hooks/useStylePresets';
import { CheckSquare, Plus, Square } from 'lucide-react';
import { LibraryToolbar } from './LibraryToolbar';
import { Button } from '../../ui/button';
import { Badge } from '../../ui/badge';
import { EmptyBlock } from '../../ui/empty-row';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import { selectableChipClass } from '../../ui/selection';
import { emitLibraryImport } from '../../../utils/libraryImportLauncher';
import { showError, showSuccess } from '../../../utils/toast';
import { askConfirm } from '../../../utils/confirmAction';
import { usePresetViewPrefs, type PresetSort } from './useLibraryViewPrefs';
import {
  buildPresetRows,
  filterPresetRows,
  sortPresetRows,
  type PresetRow,
} from './presets/presetRows';
import { applyPresetToBookStyle } from '../../style/styleOperators';
import { StylePresetDialog } from '../../style/StylePresetDialog';
import { CATALOG_DETAIL_WIDTH_WIDE, CatalogBrowser } from '../../pickers/CatalogBrowser';
import type { CatalogItemBase } from '../../pickers/types';
import { LibraryRow } from './LibraryRow';
import { LibraryDetailActions } from './LibraryDetailActions';
import type { LibraryRowAction } from './libraryActions';
import { useLibrarySelection } from './selection';
import { StyleProfileView } from './StyleProfileView';
import { syntheticProfileFromPreset } from '../../../utils/catalogOverlay';

const SORTS: Array<{ id: PresetSort; label: string }> = [
  { id: 'genreFirst', label: 'Сначала жанровые' },
  { id: 'name', label: 'По имени' },
  { id: 'genre', label: 'По жанру' },
];

/** Запись списка пресетов: строка + синтетический профиль для операторов. */
interface PresetItem extends CatalogItemBase {
  row: PresetRow;
}

/**
 * «Пресеты» — третья под-вкладка Библиотеки: **готовые шаблоны стиля** двух
 * видов в одном списке.
 *
 *  - **встроенные жанровые (15)** — каталог, только чтение: «Применить к книге»
 *    или «Создать копию»; ни удаления, ни правки, ни чекбокса;
 *  - **свои** из оверлея — полный набор действий, включая массовое удаление.
 *
 * Пресет — это готовый шаблон (операторы + образец + антипаттерны), который
 * применяется к книге **вместо** комбинации авторов. В строке остались имя, жанр
 * и источник, а операторы, образец и «Избегать» читаются в панели:
 * ровно за этим её и открывают. Оба действия каталога («Применить к книге»,
 * «Создать копию») — на строке: применение не должно требовать наведения.
 *
 * Массовые операции — только про свои и только в режиме выбора: у жанровых
 * чекбокса нет, «Выбрать все» считает свои строки.
 */
export const LibraryPresetsTab: React.FC = () => {
  const customPresets = useLibraryStore(state => state.overlay.stylePresets);
  const removePreset = useLibraryStore(state => state.removePreset);
  const addPreset = useLibraryStore(state => state.addPreset);
  const currentBook = useBookStore(state => state.currentBook);
  const updateBookStyle = useBookStore(state => state.updateBookStyle);
  const { genrePresets } = useStylePresets();

  const [view, updateView] = usePresetViewPrefs();
  const selection = useLibrarySelection('presets');
  const [editing, setEditing] = useState<{ preset: AuthorStylePreset | null } | null>(null);

  const rows = useMemo(
    () => buildPresetRows(genrePresets, customPresets),
    [genrePresets, customPresets]
  );
  const visible = useMemo(
    () => sortPresetRows(filterPresetRows(rows, view.query), view.sort),
    [rows, view.query, view.sort]
  );

  const items = useMemo<PresetItem[]>(
    () =>
      visible.map(row => ({
        id: `${row.kind}:${row.preset.id}`,
        label: row.preset.name,
        row,
      })),
    [visible]
  );

  // Выбор — только свои пресеты: у каталога нет ни чекбокса, ни удаления.
  const visibleCustomIds = useMemo(
    () => visible.filter(row => row.kind === 'custom').map(row => row.preset.id),
    [visible]
  );
  const selectedPresets = customPresets.filter(preset => selection.selected.has(preset.id));

  const handleBulkDelete = async () => {
    if (selectedPresets.length === 0) {
      showError('Пресеты не выбраны');
      return;
    }
    const ok = await askConfirm({
      title: `Удалить свои пресеты: ${selectedPresets.length}?`,
      description: 'Пресеты исчезнут из селектора стиля книги.',
      danger: true,
    });
    if (!ok) return;
    for (const preset of selectedPresets) removePreset(preset.id);
    selection.deselectAll();
    showSuccess(`Удалено пресетов: ${selectedPresets.length}`);
  };

  const removeOne = async (preset: AuthorStylePreset) => {
    const ok = await askConfirm({
      title: `Удалить пресет «${preset.name}»?`,
      description: 'Пресет исчезнет из селектора стиля книги.',
      danger: true,
    });
    if (!ok) return;
    removePreset(preset.id);
    showSuccess(`Пресет «${preset.name}» удалён`);
  };

  /**
   * «Применить к книге» — тот же путь записи, что у селектора стиля
   * (`applyPresetToBookStyle` → `updateBookStyle`). Комбинация заменяется одной
   * жанровой манерой, поэтому при непустой комбинации спрашиваем подтверждение:
   * молча стереть выбранных авторов нельзя.
   */
  const applyGenrePreset = async (preset: GenreStylePreset) => {
    if (!currentBook) return;
    const hasCombination = (currentBook.styleConfig?.selectedAuthors.length ?? 0) > 0;
    if (hasCombination) {
      const ok = await askConfirm({
        title: `Применить пресет «${preset.name}»?`,
        description: 'Текущая комбинация стилей будет заменена одной жанровой манерой.',
        confirmLabel: 'Применить',
      });
      if (!ok) return;
    }
    updateBookStyle(applyPresetToBookStyle(currentBook.styleConfig, preset));
    showSuccess(`Пресет «${preset.name}» применён к книге`);
  };

  /** Своя манера применяется тем же путём, что жанровый пресет. */
  const applyCustomPreset = async (preset: AuthorStylePreset) => {
    if (!currentBook) return;
    const hasCombination = (currentBook.styleConfig?.selectedAuthors.length ?? 0) > 0;
    if (hasCombination) {
      const ok = await askConfirm({
        title: `Применить манеру «${preset.name}»?`,
        description: 'Текущая комбинация стилей будет заменена одной манерой.',
        confirmLabel: 'Применить',
      });
      if (!ok) return;
    }
    updateBookStyle(applyPresetToBookStyle(currentBook.styleConfig, preset));
    showSuccess(`Манера «${preset.name}» применена к книге`);
  };

  /** Копия каталога — в свои: каталог неизменяем, правки живут в оверлее. */
  const copyGenrePreset = (preset: GenreStylePreset) => {
    addPreset({
      name: `${preset.name} (копия)`,
      genre: preset.genre,
      style: preset.style,
    });
    showSuccess('Копия пресета создана — правьте её в этой вкладке');
  };

  const actionsFor = (row: PresetRow): LibraryRowAction[] => {
    if (row.kind === 'genre') {
      return [
        {
          id: 'apply',
          testId: `library-presets-apply-${row.preset.id}`,
          label: currentBook ? 'Применить к книге' : 'Откройте книгу',
          // Без открытой книги записывать стиль некуда: кнопка выключена, а
          // причина — в подсказке, а не только в подписи-обманке.
          disabled: !currentBook,
          hint: currentBook ? undefined : 'Откройте книгу, чтобы применить пресет',
          onClick: () => void applyGenrePreset(row.preset),
        },
        {
          id: 'copy',
          testId: `library-presets-copy-${row.preset.id}`,
          onClick: () => copyGenrePreset(row.preset),
        },
      ];
    }
    return [
      {
        id: 'apply',
        testId: `library-presets-apply-${row.preset.id}`,
        label: currentBook ? 'Применить к книге' : 'Откройте книгу',
        disabled: !currentBook,
        hint: currentBook ? undefined : 'Откройте книгу, чтобы применить манеру',
        onClick: () => void applyCustomPreset(row.preset),
      },
      {
        id: 'enrich',
        testId: `library-presets-enrich-${row.preset.id}`,
        onClick: () =>
          emitLibraryImport({
            kind: 'presets',
            mode: 'enrich',
            targets: [row.preset.name],
            origin: 'library-row',
          }),
      },
      {
        id: 'edit',
        label: 'Изменить пресет',
        onClick: () => setEditing({ preset: row.preset }),
      },
      {
        id: 'delete',
        label: 'Удалить пресет',
        onClick: () => void removeOne(row.preset),
      },
    ];
  };

  return (
    <div className="space-y-4">
      <LibraryToolbar
        query={view.query}
        onQuery={query => updateView({ query })}
        placeholder="Поиск пресета"
        filters={
          <Select value={view.sort} onValueChange={sort => updateView({ sort: sort as PresetSort })}>
            <SelectTrigger
              data-testid="library-presets-sort"
              className="h-9 rounded-xl text-xs sm:w-44"
            >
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
        }
        actions={
          <>
            <Button
              onClick={() => setEditing({ preset: null })}
              data-testid="library-presets-new"
              className="gap-1.5 rounded-xl text-xs"
            >
              <Plus className="h-3.5 w-3.5" /> Новый пресет
            </Button>
            <Button
              variant="outline"
              onClick={() => (selection.selectMode ? selection.exit() : selection.enter())}
              aria-pressed={selection.selectMode}
              data-testid={
                selection.selectMode
                  ? 'library-presets-select-done'
                  : 'library-presets-select-mode'
              }
              className={cnSelectable(selection.selectMode)}
            >
              <CheckSquare className="h-3.5 w-3.5" />
              {selection.selectMode ? 'Готово' : 'Выбрать'}
            </Button>
          </>
        }
      />

      {/* Массово — только удаление своих пресетов: показывать/скрывать здесь нечего. */}
      {selection.selectMode && (
        <div
          data-testid="library-presets-bulk-bar"
          className="flex flex-col gap-2 rounded-xl bg-zinc-50 px-3 py-2.5 text-xs dark:bg-zinc-800/40 lg:flex-row lg:items-center lg:justify-between"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="font-semibold text-zinc-800 dark:text-zinc-100"
              data-testid="library-presets-selected-count"
            >
              выбрано: {selection.selected.size}
            </span>
            <button
              type="button"
              onClick={selection.deselectAll}
              data-testid="library-presets-deselect"
              className="flex items-center gap-1.5 rounded-lg px-2 py-1 font-semibold text-muted-foreground transition-colors hover:text-zinc-900 dark:hover:text-zinc-100"
            >
              <Square className="h-3.5 w-3.5" /> Снять
            </button>
            <button
              type="button"
              onClick={() => selection.selectAll(visibleCustomIds)}
              data-testid="library-presets-select-all"
              className="flex items-center gap-1.5 rounded-lg px-2 py-1 font-semibold text-zinc-600 transition-colors hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-zinc-50"
            >
              <CheckSquare className="h-3.5 w-3.5" /> Выбрать все свои
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleBulkDelete()}
              disabled={selectedPresets.length === 0}
              data-testid="library-presets-bulk-delete"
              className="h-7 rounded-lg text-2xs text-danger hover:text-danger"
            >
              Удалить свои пресеты
            </Button>
          </div>
        </div>
      )}

      <CatalogBrowser<PresetItem>
        items={items}
        listTestId="library-presets-list"
        detailTestId="library-presets-detail"
        detailClassName={CATALOG_DETAIL_WIDTH_WIDE}
        listClassName="space-y-1"
        detailPlaceholder="Наведите строку — операторы, образец и антипаттерны появятся здесь."
        emptyNode={
          <EmptyBlock
            testId="library-presets-not-found"
            title="Ничего не найдено"
            hint="Измените запрос поиска."
          />
        }
        renderRow={(item, state) => {
          const row = item.row;
          const isGenre = row.kind === 'genre';
          return (
            <LibraryRow
              testId={
                isGenre
                  ? `library-presets-genre-${row.preset.id}`
                  : `library-presets-card-${row.preset.id}`
              }
              rowTestId={`library-presets-row-${row.preset.id}`}
              selectLabel={`Выбрать пресет «${row.preset.name}»`}
              selectTestId={`library-presets-select-${row.preset.id}`}
              // У каталога чекбокса нет и в режиме выбора: массовые операции про свои.
              selectMode={selection.selectMode && !isGenre}
              selected={!isGenre && selection.selected.has(row.preset.id)}
              onSelect={() => selection.toggle(row.preset.id)}
              focused={state.focused}
              onOpen={state.onFocus}
              title={row.preset.name}
              // В строке только состояние: «Свой» у своих пресетов. Жанр
              // печатается строкой «Основной» в панели, а пометки источника
              // ушли вместе с бейджем «встроенный».
              badges={
                !isGenre && (
                  <Badge variant="info" size="sm">
                    Свой
                  </Badge>
                )
              }
              hint={`${row.preset.style.tonality} · темп ${row.preset.style.tempo}`}
            />
          );
        }}
        renderDetail={item => {
          const { preset } = item.row;
          return (
            <div className="space-y-2.5">
              {/* Имя печатает строка списка: в панели оно нужно только от `sm`,
                  где панель стоит отдельной колонкой. Бейджа жанра здесь нет —
                  жанр печатает строка «Основной» в группах. */}
              <div className="hidden flex-wrap items-center gap-1.5 sm:flex">
                <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                  {preset.name}
                </span>
              </div>

              <StyleProfileView profile={syntheticProfileFromPreset(preset)} />

              {item.row.kind === 'genre' && (
                <p className="text-2xs leading-snug text-muted-foreground">
                  Встроенный шаблон: применяйте его к книге или создайте копию и правьте её —
                  правки хранятся в вашей Библиотеке.
                </p>
              )}

              <LibraryDetailActions actions={actionsFor(item.row)} />
            </div>
          );
        }}
      />

      <div className="flex flex-wrap items-center justify-between gap-2 text-2xs text-muted-foreground">
        <span data-testid="library-presets-summary">
          Показано {visible.length} из {rows.length} · выбрано {selection.selected.size}
        </span>
      </div>

      {/* Пустое состояние честное: жанровые есть всегда, поэтому «пресетов пока
          нет» больше не бывает — бывает «своих пока нет». */}
      {customPresets.length === 0 && !view.query && (
        <div
          data-testid="library-presets-no-custom"
          className="flex flex-wrap items-center gap-2 rounded-xl bg-zinc-50 px-3 py-2 text-2xs text-muted-foreground dark:bg-zinc-800/40"
        >
          <span>Своих пресетов пока нет ·</span>
          <button
            type="button"
            onClick={() => setEditing({ preset: null })}
            data-testid="library-presets-empty-create"
            className="rounded-lg px-1.5 py-0.5 font-semibold text-primary transition-colors hover:bg-primary/10"
          >
            + Новый пресет
          </button>
        </div>
      )}

      {editing && <StylePresetDialog preset={editing.preset} onClose={() => setEditing(null)} />}
    </div>
  );
};

/** Класс чипа режима выбора: та же пара состояний, что у соседних кнопок. */
function cnSelectable(pressed: boolean): string {
  return ['gap-1.5 rounded-xl text-xs', selectableChipClass(pressed)].join(' ');
}
