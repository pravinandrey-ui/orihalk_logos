import React, { useState } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { PROVIDER_ORDER } from '../../data/providers';
import { EntityCrudTab } from './EntityCrudTab';
import { GlossaryTab } from './GlossaryTab';
import { TimelineTab } from './TimelineTab';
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
import { emitAppCommand } from '../../utils/commandBus';
import { BibleCompactionDialog } from './BibleCompactionDialog';
import { SeriesOverviewDialog } from '../projects/SeriesOverviewDialog';
import { StoryMovementSection } from './StoryMovementSection';
import { CycleWorldOverview } from './CycleWorldOverview';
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
  Clock,
} from 'lucide-react';
import { CONTINUITY } from '../icons/semantics';
import { useInterfaceMode } from '../../hooks/useInterfaceMode';

/** Провайдеры, у которых проверяем наличие ключа для ИИ-сжатия, — в общем порядке. */
const PROVIDERS = PROVIDER_ORDER;

export const BookBible: React.FC<{
  onOpenLibrary?: () => void;
  request?: {
    tab?: 'characters' | 'locations' | 'items' | 'plotLines' | 'timeline' | 'movement' | 'glossary' | 'style';
    storyView?: 'graph' | 'scenes';
    seq: number;
  } | null;
}> = ({ onOpenLibrary, request }) => {
  const currentBook = useBookStore(state => state.currentBook);
  const { showAi } = useInterfaceMode();
  const updateBookStyle = useBookStore(state => state.updateBookStyle);
  const setBookGenre = useBookStore(state => state.setBookGenre);
  // Жанры книги: справочник + оверлей Библиотеки (свои жанры, популярная полка).
  const overlay = useLibraryStore(state => state.overlay);
  const hasProviderKey = useSettingsStore(state =>
    PROVIDERS.some(provider =>
      provider === 'local'
        ? state.settings.local.model.trim().length > 0
        : state.settings[provider].apiKey.trim().length > 0
    )
  );
  const [activeTab, setActiveTab] = useState<
    'characters' | 'locations' | 'items' | 'plotLines' | 'timeline' | 'movement' | 'glossary' | 'style'
  >('characters');
  const [scope, setScope] = useState<'book' | 'cycle'>('book');
  const [isStyleModalOpen, setIsStyleModalOpen] = useState(false);
  const [isCompactionOpen, setIsCompactionOpen] = useState(false);
  const [isSeriesOpen, setIsSeriesOpen] = useState(false);

  // Справочник жанров + «популярная» полка оверлея.
  const allGenres = React.useMemo(() => getEffectiveGenres(overlay), [overlay]);
  const popularGenres = React.useMemo(() => getPopularGenres(overlay), [overlay]);
  const bookId = currentBook?.id ?? null;
  React.useEffect(() => {
    setScope('book');
  }, [bookId]);
  React.useEffect(() => {
    if (!showAi && activeTab === 'style') setActiveTab('characters');
  }, [showAi, activeTab]);
  // Deep-link из палитры/меню: открыть нужный раздел «Мира».
  React.useEffect(() => {
    if (!request?.tab) return;
    if (request.tab === 'style' && !showAi) return;
    setActiveTab(request.tab);
  }, [request?.seq, request?.tab, showAi]);
  if (!currentBook) {
    return (
      <div className={cn(SECTION_CONTAINER, SECTION_STACK)}>
        <div
          data-testid="bible-empty-no-book"
          className="mx-auto flex max-w-lg flex-col items-center rounded-2xl border border-border bg-card px-6 py-12 text-center shadow-sm"
        >
          <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 text-primary dark:bg-primary/15">
            <BookOpen className="h-8 w-8" />
          </div>
          <h1 className="text-lg font-bold text-foreground">Книга не выбрана</h1>
          <p className="mt-1 max-w-md text-xs leading-relaxed text-muted-foreground">
            Библия мира принадлежит выбранной книге. Откройте книгу в списке или создайте
            новую — персонажи, локации, хронология и стиль появятся здесь.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <Button
              onClick={() => onOpenLibrary?.()}
              data-testid="bible-open-library"
              className="gap-1.5 text-xs"
            >
              <BookOpen className="h-4 w-4" /> Открыть список книг
            </Button>
            <Button
              variant="outline"
              onClick={() => emitAppCommand({ type: 'open-new-book' })}
              data-testid="bible-create-book"
              className="gap-1.5 text-xs"
            >
              Создать книгу
            </Button>
          </div>
        </div>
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
      : `Длинные описания у записей: ${compactableCount}`;

  const navItems = [
    { id: 'characters', label: 'Персонажи', icon: Users, count: characters.length },
    { id: 'locations', label: 'Локации', icon: MapPin, count: locations.length },
    { id: 'items', label: 'Предметы', icon: Package, count: items.length },
    { id: 'plotLines', label: 'Сюжетные линии', icon: GitBranch, count: plotLines.length },
    { id: 'timeline', label: 'Хронология', icon: Clock, count: currentBook.timeline?.length ?? 0 },
    { id: 'movement', label: 'Сюжет', icon: CONTINUITY },
    { id: 'glossary', label: 'Термины', icon: SpellCheck, count: (currentBook.terms ?? []).length },
    ...(showAi
      ? [{ id: 'style', label: 'Стиль книги', icon: Feather, count: manner ? 1 : undefined }]
      : []),
  ] as const;

  const renderNavButton = (
    item: (typeof navItems)[number],
    horizontal: boolean
  ) => {
    const Icon = item.icon;
    const isActive = activeTab === item.id;
    return (
      <button
        key={item.id}
        type="button"
        role="tab"
        aria-selected={isActive}
        data-testid={horizontal ? `bible-nav-mobile-${item.id}` : `bible-nav-${item.id}`}
        onClick={() => setActiveTab(item.id as typeof activeTab)}
        className={cn(
          'flex items-center gap-2 rounded-xl border text-left text-xs font-medium transition-colors',
          horizontal ? 'shrink-0 px-2.5 py-2' : 'px-2.5 py-2',
          isActive
            ? 'border-primary/30 bg-card text-foreground shadow-sm'
            : 'border-transparent text-muted-foreground hover:bg-card hover:text-foreground'
        )}
      >
        <Icon className={cn('h-3.5 w-3.5 shrink-0', isActive ? 'text-primary' : '')} />
        <span className="min-w-0 truncate">{item.label}</span>
        {'count' in item && typeof item.count === 'number' && (
          <span className="shrink-0 text-2xs tabular-nums text-muted-foreground">
            {item.count}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className={cn(SECTION_CONTAINER, SECTION_STACK)}>
      {/* Шапка раздела — тот же `SectionHeader`, что в остальных четырёх:
          акцентный квадрат, `h1`, одна строка пояснения. */}
      <SectionHeader
        icon={BookOpen}
        title={`Библия мира книги «${currentBook.title}»`}
        hint="Персонажи, места, вещи, сюжетные линии и стиль книги — всё, что должно оставаться согласованным"
        actions={
          showAi && scope === 'book' ? (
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
          ) : undefined
        }
      />

      {currentBook.seriesId && (
        <div
          className="flex flex-wrap items-center justify-between gap-2"
          data-testid="bible-scope-row"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
              Что смотрим
            </span>
            <SegmentedControl
              value={scope}
              onChange={setScope}
              ariaLabel="Мир книги или цикла"
              size="xs"
              className="w-fit"
              testId="bible-scope"
              options={[
                { id: 'book', label: 'Книга' },
                { id: 'cycle', label: 'Цикл' },
              ]}
            />
          </div>
          <span className="text-2xs text-muted-foreground">
            Книга входит в цикл: «Цикл» показывает общий мир и тома.
          </span>
        </div>
      )}

      {scope === 'cycle' && currentBook.seriesId ? (
        <CycleWorldOverview book={currentBook} onOpenSeries={() => setIsSeriesOpen(true)} />
      ) : (
        <>
      {/* Навигация «Мира» как в настройках: слева разделы, справа активный. */}
      <div className="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-start">
        <nav
          role="tablist"
          aria-label="Разделы мира"
          data-testid="bible-nav"
          className="hidden w-[204px] shrink-0 flex-col gap-1 lg:sticky lg:top-4 lg:flex"
        >
          {navItems.map(item => renderNavButton(item, false))}
        </nav>

        <div className="min-w-0 lg:hidden">
          <div
            role="tablist"
            aria-label="Разделы мира"
            data-testid="bible-nav-mobile"
            className="flex gap-1 overflow-x-auto pb-1 scrollbar-none"
          >
            {navItems.map(item => renderNavButton(item, true))}
          </div>
        </div>

        {/* Контент активного раздела */}
        <div className="min-w-0 flex-1" data-testid={`bible-panel-${activeTab}`} role="tabpanel">
        {activeTab === 'characters' && <EntityCrudTab config={charactersTabConfig} />}
        {activeTab === 'locations' && <EntityCrudTab config={locationsTabConfig} />}
        {activeTab === 'items' && <EntityCrudTab config={itemsTabConfig} />}
        {activeTab === 'plotLines' && <EntityCrudTab config={plotLinesTabConfig} />}
        {activeTab === 'timeline' && <TimelineTab book={currentBook} />}
        {activeTab === 'movement' && (
          <StoryMovementSection
            book={currentBook}
            viewRequest={
              request?.storyView
                ? { view: request.storyView, seq: request.seq }
                : null
            }
          />
        )}
        {activeTab === 'glossary' && <GlossaryTab />}
        {showAi && activeTab === 'style' && (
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
                    onEnrich={showAi ? genre => emitGenreEnrichment(genre, 'workspace') : undefined}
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
      </div>

        </>
      )}

      {/* Модалка выбора стиля */}
      <StyleSelectorModal
        open={isStyleModalOpen}
        onOpenChange={setIsStyleModalOpen}
        styleConfig={styleConfig}
        onSave={updateBookStyle}
      />

      {/* Подтверждение и прогресс ИИ-сжатия — отдельный компонент */}
      <BibleCompactionDialog open={isCompactionOpen} onOpenChange={setIsCompactionOpen} />
      {currentBook.seriesId && (
        <SeriesOverviewDialog open={isSeriesOpen} onOpenChange={setIsSeriesOpen} book={currentBook} />
      )}
    </div>
  );
};
