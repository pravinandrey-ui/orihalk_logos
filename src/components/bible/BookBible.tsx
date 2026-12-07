import React, { useState } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { PROVIDER_ORDER } from '../../data/providers';
import { EntityCrudTab } from './EntityCrudTab';
import { GlossaryTab } from './GlossaryTab';
import {
  charactersTabConfig,
  itemsTabConfig,
  locationsTabConfig,
  plotLinesTabConfig,
} from './bibleEntityConfigs';
import { StyleSelectorModal } from '../style/StyleSelectorModal';
import { GenrePicker } from '../style/GenrePicker';
import { emitGenreEnrichment } from '../../utils/libraryImportLauncher';
import { useLibraryStore } from '../../stores/useLibraryStore';
import { getEffectiveGenres, getPopularGenres } from '../../data/genreCatalogue';
import { StyleOperatorTable } from '../style/StyleOperatorTable';
import { toggleBookGenre } from '../../utils/bookStyleGenres';
import { collectCompactionTargets } from '../../utils/bibleCompaction';
import { launchMetaChannel } from '../../utils/launchChannel';
import { BibleCompactionDialog } from './BibleCompactionDialog';
import { Button } from '../ui/button';
import { SegmentedControl } from '../ui/segmented-control';
import { cn } from '@/lib/utils';
import { SectionHeader } from '../layout/SectionHeader';
import { SECTION_CONTAINER, SECTION_STACK } from '../layout/sectionChrome';
import {
  BookOpen,
  Users,
  MapPin,
  Package,
  GitBranch,
  Feather,
  Sliders,
  Minimize2,
  SpellCheck,
} from 'lucide-react';

/** Провайдеры, у которых проверяем наличие ключа для ИИ-сжатия, — в общем порядке. */
const PROVIDERS = PROVIDER_ORDER;

export const BookBible: React.FC = () => {
  const currentBook = useBookStore(state => state.currentBook);
  const updateBookStyle = useBookStore(state => state.updateBookStyle);
  const setBookGenre = useBookStore(state => state.setBookGenre);
  // Жанры книги: справочник + оверлей Библиотеки (свои жанры, популярная полка).
  const overlay = useLibraryStore(state => state.overlay);
  const hasProviderKey = useSettingsStore(state =>
    PROVIDERS.some(p => state.settings[p].apiKey.trim().length > 0)
  );
  const [activeTab, setActiveTab] = useState<
    'characters' | 'locations' | 'items' | 'plotLines' | 'glossary' | 'style'
  >('characters');
  const [isStyleModalOpen, setIsStyleModalOpen] = useState(false);
  const [isCompactionOpen, setIsCompactionOpen] = useState(false);

  // Справочник жанров + «популярная» полка оверлея.
  const allGenres = React.useMemo(() => getEffectiveGenres(overlay), [overlay]);
  const popularGenres = React.useMemo(() => getPopularGenres(overlay), [overlay]);
  if (!currentBook) {
    return (
      <div className="p-12 text-center text-muted-foreground">
        Выберите или создайте книгу, чтобы открыть её Библию мира.
      </div>
    );
  }

  const { characters, locations, items, plotLines } = currentBook.entities;
  const styleConfig = currentBook.styleConfig;
  const selectedAuthors = styleConfig?.selectedAuthors || [];
  const selectedGenres = styleConfig?.selectedGenres || [];
  /** Манера книги — первая запись со снимком профиля (манера одна). */
  const manner = selectedAuthors.find(author => author.styleProfile) ?? null;

  /**
   * Правка жанров прямо в Библии: сохраняем стиль книги и синхронизируем
   * производное поле `genre` (его читают промпты, хранилище и экспорт).
   *
   * Само правило — в `toggleBookGenre`: `updateBookStyle` принимает **полный**
   * конфиг и заменяет его целиком, поэтому базой идёт существующий конфиг, иначе
   * правила стиля, «избегать» и гибкость манеры терялись бы на каждом клике.
   */
  const toggleGenre = (genre: string) => {
    const next = toggleBookGenre(styleConfig, genre);
    updateBookStyle(next.styleConfig);
    // Жанр — проекция выбора: сняли последний жанр — жанр книги исчезает.
    setBookGenre(next.genre);
  };

  // Сущности с разросшимся лором / устаревшая сводка — кандидаты на сжатие.
  const compactableCount = collectCompactionTargets(currentBook.entities).length;
  // Канал решает, нужен ли ключ: во внешнем чате сжатие идёт вручную, поэтому
  // без ключа кнопка остаётся рабочей — иначе автор не увидел бы сам путь.
  // Шов тот же, что у диалога сжатия: подпись и сам запуск не разойдутся.
  const compactionChannel = launchMetaChannel(currentBook, 'bibleCompactor');
  const keyMissing = !hasProviderKey && compactionChannel !== 'external';
  // Дизейбл кнопки обязан объяснять себя: без ключа или без кандидатов нажатие
  // выглядело бы поломкой.
  const compactionHint = keyMissing
    ? 'Нужен ключ провайдера в настройках API'
    : compactableCount === 0
      ? 'Все описания уже короткие'
      : `Длинный лор у сущностей: ${compactableCount}`;

  return (
    <div className={cn(SECTION_CONTAINER, SECTION_STACK)}>
      {/* Шапка раздела — тот же `SectionHeader`, что в остальных четырёх:
          акцентный квадрат, `h1`, одна строка пояснения. */}
      <SectionHeader
        icon={BookOpen}
        title={`Библия мира книги «${currentBook.title}»`}
        hint="Единый источник истины: персонажи, предметы, локации, сюжетные линии, термины и литературный стиль"
        actions={
          /* Единственное действие шапки: количества уже стоят в сегментах-вкладках,
             поэтому пиллы с «Персонажей: N» дублировали бы их. */
          <Button
            variant="outline"
            onClick={() => setIsCompactionOpen(true)}
            disabled={keyMissing || compactableCount === 0}
            title={compactionHint}
            data-testid="bible-compaction-open"
            className="h-9 shrink-0 gap-1.5 rounded-xl border-zinc-200 text-xs dark:border-zinc-800"
          >
            <Minimize2 className="h-3.5 w-3.5 text-success" />
            Сжать описания (ИИ)
            {compactableCount > 0 && (
              <span className="font-semibold tabular-nums text-muted-foreground">
                · {compactableCount}
              </span>
            )}
          </Button>
        }
      />

      {/* Навигационные вкладки Библии */}
      <SegmentedControl
        value={activeTab}
        onChange={setActiveTab}
        ariaLabel="Вкладки Библии мира"
        semantics="tabs"
        scroll
        options={[
          {
            id: 'characters',
            label: 'Персонажи',
            icon: <Users className="h-3.5 w-3.5" />,
            count: characters.length,
          },
          {
            id: 'locations',
            label: 'Локации',
            icon: <MapPin className="h-3.5 w-3.5" />,
            count: locations.length,
          },
          {
            id: 'items',
            label: 'Предметы',
            icon: <Package className="h-3.5 w-3.5" />,
            count: items.length,
          },
          {
            id: 'plotLines',
            label: 'Сюжетные линии',
            icon: <GitBranch className="h-3.5 w-3.5" />,
            count: plotLines.length,
          },
          {
            id: 'glossary',
            label: 'Термины',
            icon: <SpellCheck className="h-3.5 w-3.5" />,
            count: (currentBook.terms ?? []).length,
          },
          {
            id: 'style',
            label: 'Стиль книги',
            icon: <Feather className="h-3.5 w-3.5" />,
            count: manner ? 1 : undefined,
          },
        ]}
      />

      {/* Контент активной вкладки */}
      <div>
        {activeTab === 'characters' && <EntityCrudTab config={charactersTabConfig} />}
        {activeTab === 'locations' && <EntityCrudTab config={locationsTabConfig} />}
        {activeTab === 'items' && <EntityCrudTab config={itemsTabConfig} />}
        {activeTab === 'plotLines' && <EntityCrudTab config={plotLinesTabConfig} />}
        {activeTab === 'glossary' && <GlossaryTab />}
        {activeTab === 'style' && (
          <div className={SECTION_STACK}>
            <div className="p-6 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-100 dark:border-zinc-800 pb-4">
                <div>
                  <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                    <Feather className="w-5 h-5 text-primary" />
                    <span>Стилевой профиль произведения</span>
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Задает индивидуальный тон, ритм фраз, словарный регистр и манеру повествования для нейросети
                  </p>
                </div>

                <Button onClick={() => setIsStyleModalOpen(true)} className="rounded-xl text-xs gap-1.5">
                  <Sliders className="w-3.5 h-3.5" />
                  <span>Изменить манеру</span>
                </Button>
              </div>

              {/* Жанровые ориентиры — тот же пикер, что в мастере и модалке стиля. */}
              <div className="space-y-2">
                <span className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                  Жанровые ориентиры:
                </span>
                {(
                  <GenrePicker
                    selectedGenres={selectedGenres}
                    onToggle={toggleGenre}
                    allGenres={allGenres}
                    popularGenres={popularGenres}
                    onEnrich={genre => emitGenreEnrichment(genre, 'workspace')}
                  />
                )}
              </div>

              {/* Манера книги: одна, с операторами и входом в правку. */}
              <div className="space-y-2.5" data-testid="bible-manner">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                    Манера книги:
                  </span>
                  {manner && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setIsStyleModalOpen(true)}
                      data-testid="bible-manner-edit"
                      className="h-7 rounded-lg text-2xs"
                    >
                      Изменить
                    </Button>
                  )}
                </div>

                {!manner ? (
                  <div className="rounded-2xl bg-zinc-50 p-6 text-center text-xs text-muted-foreground dark:bg-zinc-800/40">
                    Манера не выбрана. Мастер прозы опирается только на жанровое руководство.
                  </div>
                ) : (
                  <div className="space-y-2 rounded-2xl border border-zinc-200/80 bg-zinc-50/60 p-4 dark:border-zinc-800 dark:bg-zinc-800/40">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-xs font-bold text-zinc-900 dark:text-zinc-100">
                        «{manner.authorName}»
                      </span>
                    </div>
                    {manner.styleProfile && (
                      <StyleOperatorTable profile={manner.styleProfile} compact />
                    )}
                  </div>
                )}
              </div>

              {/* Заметки по тону */}
              {styleConfig?.customToneInstructions && (
                <div className="p-3.5 rounded-2xl bg-primary/10 dark:bg-primary/15 border border-primary/25 dark:border-primary/30 text-xs">
                  <span className="font-bold text-primary dark:text-primary">
                    Индивидуальные акценты языка:
                  </span>{' '}
                  <span className="text-primary dark:text-primary">
                    {styleConfig.customToneInstructions}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Модалка выбора стиля */}
      <StyleSelectorModal
        open={isStyleModalOpen}
        onOpenChange={setIsStyleModalOpen}
        styleConfig={styleConfig}
        onSave={updateBookStyle}
      />

      {/* Подтверждение и прогресс ИИ-сжатия — отдельный компонент */}
      <BibleCompactionDialog open={isCompactionOpen} onOpenChange={setIsCompactionOpen} />
    </div>
  );
};
