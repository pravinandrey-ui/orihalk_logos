import React, { useMemo, useRef, useState } from 'react';
import {
  Download,
  Library,
  MoreHorizontal,
  Palette,
  Tags,
  Undo2,
  Upload,
  Wand2,
  type LucideIcon,
} from 'lucide-react';
import { SubTabHeader } from './SubTabHeader';
import { useLibraryStore } from '../../stores/useLibraryStore';
import { getAllGenres, POPULAR_GENRES } from '../../data/genreCatalogue';
import { GENRE_STYLE_PRESETS } from '../../data/genreStylePresets';
import { LIBRARY_TAB_LABELS } from '../../data/detailsTabs';
import { Button } from '../ui/button';
import { SegmentedControl } from '../ui/segmented-control';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { buildGenreRows } from './library/types';
import { LibraryGenresTab } from './library/LibraryGenresTab';
import { LibraryPresetsTab } from './library/LibraryPresetsTab';
import { emitGenreEnrichment, emitLibraryImport } from '../../utils/libraryImportLauncher';
import { BRAND } from '../../utils/brand';
import { downloadArtifact } from '../../utils/exportHelpers';
import {
  exportLibraryOverlayJson,
  importLibraryOverlayJson,
} from '../../utils/workspaceTransfer';
import { showError, showSuccess } from '../../utils/toast';

type LibraryTab = 'presets' | 'genres';

const TABS: Array<{ id: LibraryTab; label: string; icon: LucideIcon }> = [
  // Порядок — от главного: манера (пресет) выбирается чаще, чем жанр правится.
  // Подписи — из словаря «Деталей» (`data/detailsTabs`): поиск настроек и таб
  // называют раздел одним именем.
  { id: 'presets', label: LIBRARY_TAB_LABELS.manners, icon: Palette },
  { id: 'genres', label: LIBRARY_TAB_LABELS.genres, icon: Tags },
];

/**
 * Библиотека — четвёртая вкладка раздела «Детали».
 *
 * Две под-вкладки: **манеры** (18 жанровых пресетов + свои) и **жанры**
 * (справочник + свои). Каталога авторов больше нет: единственный носитель
 * манеры — пресет, а имена авторов пользователь вводит словами при сборке своей
 * манеры. Всё, что правит пользователь (свои жанры, скрытия, полка «Популярные»,
 * пресеты, метаданные жанров), живёт в локальном оверлее на этом устройстве.
 * Раздел показывает и скрытые записи — иначе их нельзя было бы вернуть.
 */
export const LibraryPanel: React.FC = () => {
  const overlay = useLibraryStore(state => state.overlay);
  const undo = useLibraryStore(state => state.undo);
  const historyDepth = useLibraryStore(state => state.history.length);
  const overlayFileRef = useRef<HTMLInputElement | null>(null);

  const [tab, setTab] = useState<LibraryTab>('presets');

  /** Выгрузка оверлея отдельным артефактом — для переноса Библиотеки между машинами. */
  const handleExportOverlay = () => {
    downloadArtifact({
      content: exportLibraryOverlayJson(),
      filename: `${BRAND.slug}-library.json`,
      mime: 'application/json',
    });
    showSuccess('Библиотека выгружена');
  };

  /** Импорт оверлея: сливаем с текущим, чтобы не затереть свои записи этой машины. */
  const handleImportOverlay = async (file: File | undefined) => {
    if (!file) return;
    try {
      const result = importLibraryOverlayJson(await file.text(), { mode: 'merge' });
      if (!result.success) {
        showError(result.error || 'Не удалось импортировать Библиотеку');
        return;
      }
      showSuccess(result.summary || 'Библиотека импортирована');
    } catch (e) {
      showError((e as Error).message || 'Не удалось прочитать файл');
    }
  };

  const genreRows = useMemo(
    () => buildGenreRows(getAllGenres(), overlay, POPULAR_GENRES),
    [overlay]
  );

  // Счётчик «Манеры» = жанровые (15) + свои: цифра отвечает на вопрос «сколько
  // манер я могу применить».
  const counts: Record<LibraryTab, number> = {
    presets: GENRE_STYLE_PRESETS.length + overlay.stylePresets.length,
    genres: genreRows.filter(row => !row.hidden).length,
  };

  /**
   * Мастер импорта живёт на корне приложения (`LibraryImportHost`): так его можно
   * открыть из строки пресета, из пикера жанров и поверх мастера настройки книги,
   * не теряя черновики. Здесь только отправляем запрос.
   */
  const openImport = (target: LibraryTab) =>
    emitLibraryImport({ kind: target === 'genres' ? 'genres' : 'presets', origin: 'library' });

  return (
    <div className="space-y-4">
      {/* Одна шапка под-вкладки: имя печатает `SegmentedControl` ниже, поэтому
          `h2` здесь только для скринридера. */}
      <SubTabHeader
        icon={Library}
        title="Библиотека"
        hint="Манера — готовый шаблон стиля, жанр — справочник. Правки хранятся в вашей Библиотеке."
        testId="library-header"
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => {
                if (!undo()) {
                  showError('Откатывать нечего');
                  return;
                }
                showSuccess('Последняя правка отменена');
              }}
              disabled={historyDepth === 0}
              data-testid="library-undo"
              title="Откатить последнюю правку оверлея"
              className="gap-1.5 rounded-xl text-xs"
            >
              <Undo2 className="h-3.5 w-3.5" /> Отменить
            </Button>

            {/* Редкие действия — в overflow-меню, чтобы шапка не превращалась в ряд кнопок. */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  aria-label="Ещё действия с Библиотекой"
                  data-testid="library-overflow"
                  className="h-9 w-9 rounded-xl p-0"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60 rounded-xl">
                <DropdownMenuItem
                  onSelect={handleExportOverlay}
                  data-testid="library-overlay-export"
                  className="cursor-pointer gap-2 rounded-lg"
                >
                  <Download className="h-4 w-4 text-muted-foreground" /> Выгрузить Библиотеку
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() => overlayFileRef.current?.click()}
                  data-testid="library-overlay-import"
                  className="cursor-pointer gap-2 rounded-lg"
                >
                  <Upload className="h-4 w-4 text-muted-foreground" /> Загрузить Библиотеку
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <input
              ref={overlayFileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              data-testid="library-overlay-file"
              onChange={e => {
                void handleImportOverlay(e.target.files?.[0]);
                e.target.value = '';
              }}
            />

            {/* `size="sm"` (h-8) — высота соседнего `SegmentedControl`, иконка
                14px приходит из варианта: подпись в `leading-none`, чтобы иконка
                и текст стояли по одной оптической линии. */}
            <Button
              variant="outline"
              size="sm"
              onClick={() => openImport(tab)}
              data-testid="library-import-open"
              className="gap-1.5 text-xs"
            >
              <Wand2 /> <span className="leading-none">Импорт через ИИ</span>
            </Button>
          </>
        }
      />

      <SegmentedControl
        value={tab}
        onChange={setTab}
        ariaLabel="Под-вкладки Библиотеки"
        options={TABS.map(item => {
          const Icon = item.icon;
          return {
            id: item.id,
            label: item.label,
            icon: <Icon className="h-3.5 w-3.5" />,
            count: counts[item.id],
            countTestId: `library-tab-count-${item.id}`,
          };
        })}
      />

      {/* Короткий fade + подъём при переключении под-вкладки. */}
      <div key={tab} className="animate-in space-y-4 duration-200 fade-in slide-in-from-bottom-1">
        {tab === 'genres' ? (
          <LibraryGenresTab
            rows={genreRows}
            loading={false}
            onEnrich={genre => emitGenreEnrichment(genre, 'library-row')}
          />
        ) : (
          <LibraryPresetsTab />
        )}
      </div>
    </div>
  );
};
