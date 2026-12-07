import React, { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { AppHeader, AppTab } from '../components/layout/AppHeader';
import { WritingWorkspace } from '../components/workspace/WritingWorkspace';
import { ChapterTreeSidebar } from '../components/workspace/ChapterTreeSidebar';
import { ContextPanel } from '../components/workspace/ContextPanel';
import { MobilePanels } from '../components/layout/MobilePanels';
import { MobileTabBar } from '../components/layout/MobileTabBar';
import { PanelFallback } from '../components/layout/PanelFallback';
import { AppErrorBoundary } from '../components/layout/AppErrorBoundary';
import { CommandPalette } from '../components/command/CommandPalette';
import { ApiActivityOverlay } from '../components/workspace/ApiActivityOverlay';
import { ConfirmDialogHost } from '../components/ui/ConfirmDialogHost';
import { ScrollToTop } from '../components/ui/scroll-to-top';
// Хост мастера импорта подписан на шину команд, поэтому монтируется всегда: сам
// он крошечный, а тяжёлый сеанс (каталог + мастер) грузится по первому открытию.
import { LibraryImportHost } from '../components/agents-config/library/LibraryImportHost';
import { BookImportHost } from '../components/transfer/bookImport/BookImportHost';
import { useSidePanelMode } from '../hooks/useSidePanelMode';
import { useUiDensity } from '../hooks/useUiDensity';
import { useUiMode } from '../hooks/useUiMode';
import { isTabVisible } from '../components/layout/appHeaderTabsConstants';
import { useEverOpened } from '../hooks/useEverOpened';
import { emitAppCommand, type DetailsTab } from '../utils/commandBus';
import { requestWorkspaceLeave } from '../components/workspace/workspaceLeaveGuard';
import type { PromptWorkshopRequest } from '../types/promptWorkshop';
import { useAppCommands } from './useAppCommands';
import { initialTabFromSession, useWorkspaceSession } from './useWorkspaceSession';
import { useSampleBookSeed } from './useSampleBookSeed';
import { useAutoMirror } from '../hooks/useAutoMirror';
import { useDailyWorkspaceCopy } from '../hooks/useWorkspaceCopies';
import { useBookStore } from '../stores/useBookStore';
import type { ExportKind, TransferTab } from '../components/transfer/TransferWizard';
import { cn } from '@/lib/utils';
import {
  PANEL_COLUMN,
  PANEL_RAIL,
  WORKSPACE_DOCK_SLOT_ID,
  WORKSPACE_TOP_ROW,
  WORKSPACE_TOP_SLOT_ID,
} from '../components/workspace/workspaceChrome';

// Тяжёлые разделы и модалки живут в отдельных чанках и грузятся по требованию.
const BookBible = lazy(() =>
  import('../components/bible/BookBible').then(module => ({ default: module.BookBible }))
);
const AnalyticsPanel = lazy(() =>
  import('../components/analytics/AnalyticsPanel').then(module => ({ default: module.AnalyticsPanel }))
);
const AgentManager = lazy(() =>
  import('../components/agents-config/AgentManager').then(module => ({ default: module.AgentManager }))
);
const ProjectManager = lazy(() =>
  import('../components/projects/ProjectManager').then(module => ({ default: module.ProjectManager }))
);
const ApiSettingsModal = lazy(() =>
  import('../components/settings/ApiSettingsModal').then(module => ({ default: module.ApiSettingsModal }))
);
const ApiStatsDialog = lazy(() =>
  import('../components/settings/ApiStatsDialog').then(module => ({ default: module.ApiStatsDialog }))
);
const TransferWizard = lazy(() =>
  import('../components/transfer/TransferWizard').then(module => ({ default: module.TransferWizard }))
);
const CoverDialog = lazy(() =>
  import('../components/cover/CoverDialog').then(module => ({ default: module.CoverDialog }))
);
const ModelDebugDialog = lazy(() =>
  import('../components/debug/ModelDebugDialog').then(module => ({ default: module.ModelDebugDialog }))
);
const Settings = lazy(() => import('./Settings'));

const Index: React.FC = () => {
  // Раздел при загрузке — из сессии вкладки: F5 возвращает туда, где автор был,
  // а новый запуск приложения начинается с «Книг» (`utils/workspaceSession`).
  const [activeTab, setActiveTab] = useState<AppTab>(initialTabFromSession);
  // Deep-link на вкладку Мастерской (из диалогов рабочей зоны): сам активный таб
  // приложения переключается здесь, а внутренняя вкладка — в `AgentManager`.
  const [agentTab, setAgentTab] = useState<DetailsTab | null>(null);
  // Deep-link внутрь «Промпт-мастерской»: под-вкладка + цель (чат/агент/глобально).
  const [workshopRequest, setWorkshopRequest] = useState<PromptWorkshopRequest | null>(null);
  // Единый мастер «Импорт и экспорт»: вкладка и предвыбранный тип выгрузки.
  const [isTransferOpen, setIsTransferOpen] = useState(false);
  const [transferTab, setTransferTab] = useState<TransferTab>('export');
  const [transferExportKind, setTransferExportKind] = useState<ExportKind | undefined>();
  const [isApiSettingsOpen, setIsApiSettingsOpen] = useState(false);
  const [isApiStatsOpen, setIsApiStatsOpen] = useState(false);

  // Модалки монтируем при первом открытии, чтобы не тянуть их код в стартовый чанк.
  const transferMounted = useEverOpened(isTransferOpen);
  const apiSettingsMounted = useEverOpened(isApiSettingsOpen);
  const apiStatsMounted = useEverOpened(isApiStatsOpen);

  // Палитра команд: быстрые переходы и запуск агентов.
  const [paletteOpen, setPaletteOpen] = useState(false);

  // Глобальная компоновка: режим фокусировки и выдвижная панель контекста.
  const [zenMode, setZenMode] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // Слоты панелей — единственный источник правды: колонка, выдвижная или никак.
  const panels = useSidePanelMode();
  // Лист контекста на узком экране: колонкой правит сама панель.
  const [contextOpen, setContextOpen] = useState(false);
  // Телефон: одна строка шапки, нижние вкладки и листы вместо колонок и FAB.
  const { isCompact } = useUiDensity();
  // Режим интерфейса: скрытые разделы недоступны и как цель перехода.
  const { mode } = useUiMode();
  // Открытая книга — адресат зеркала рукописи.
  const currentBookId = useBookStore(state => state.currentBook?.id ?? null);

  // Стабильные обработчики: без них React.memo на панелях не даёт эффекта.
  // Вкладку нормализуем: обработчик часто висит прямо на `onClick` и первым
  // аргументом прилетает событие клика, а не строка.
  const handleOpenTransfer = useCallback((tab: TransferTab = 'export', kind?: ExportKind) => {
    setTransferTab(tab === 'import' ? 'import' : 'export');
    setTransferExportKind(kind);
    setIsTransferOpen(true);
  }, []);
  const handleOpenImport = useCallback(() => handleOpenTransfer('import'), [handleOpenTransfer]);
  const handleOpenApiSettings = useCallback(() => setIsApiSettingsOpen(true), []);
  const handleWorkshopRequestHandled = useCallback(() => setWorkshopRequest(null), []);
  const handleOpenApiStats = useCallback(() => setIsApiStatsOpen(true), []);
  const handleToggleZen = useCallback(() => setZenMode(v => !v), []);
  const handleOpenChapterNav = useCallback(() => setMobileNavOpen(true), []);
  // Правая область колонкой не прячется: полоса значков — единственная навигация
  // по контексту. Кнопка в шапке остаётся входом в лист (`overlay`).
  const handleOpenContext = useCallback(() => setContextOpen(true), []);
  const handleToggleSidebar = useCallback(() => setSidebarCollapsed(v => !v), []);
  const handleOpenPalette = useCallback(() => setPaletteOpen(true), []);

  /**
   * Единственный путь смены вкладки: перед уходом из «Рабочей зоны» спрашиваем
   * зарегистрированный guard (`workspaceLeaveGuard` — вопрос «Вы повлияли на
   * мир?»). `false` — вкладка не меняется, автор остаётся с текстом.
   */
  const changeTab = useCallback(
    async (next: AppTab): Promise<boolean> => {
      if (next === activeTab) return true;
      // Скрытый в простом режиме раздел — не цель перехода: deep-link из
      // диалогов не должен открывать невидимую вкладку.
      if (!isTabVisible(next, mode)) return false;
      if (activeTab === 'workspace' && !(await requestWorkspaceLeave())) return false;
      setActiveTab(next);
      return true;
    },
    [activeTab, mode]
  );

  const handleBookSelected = useCallback(() => void changeTab('workspace'), [changeTab]);

  // Нижние вкладки телефона: «Главы» и «Мир» сначала возвращают в рабочую зону,
  // иначе лист открывается поверх чужого раздела.
  const handleMobileChapters = useCallback(() => {
    if (activeTab !== 'workspace') void changeTab('workspace');
    setMobileNavOpen(true);
  }, [activeTab, changeTab]);
  const handleMobileWorld = useCallback(() => {
    if (activeTab !== 'workspace') void changeTab('workspace');
    setContextOpen(true);
  }, [activeTab, changeTab]);

  // Включили простой режим на скрытом разделе — возвращаем автора к тексту.
  useEffect(() => {
    if (!isTabVisible(activeTab, mode)) setActiveTab('workspace');
  }, [activeTab, mode]);

  // Режим фокусировки: фиксируем на весь экран, прячем панели
  useEffect(() => {
    if (!zenMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZenMode(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zenMode]);

  // Ctrl/Cmd+K — открыть/закрыть палитру команд (работает и в режиме фокусировки).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      if (e.key !== 'k' && e.key !== 'K' && e.code !== 'KeyK') return;
      e.preventDefault();
      setPaletteOpen(prev => !prev);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Шина команд: deep-link во вкладки и диалоги. Разбор команд — в хуке, чтобы
  // страница оставалась в бюджете размера файла.
  const {
    analyticsFocus,
    settingsFocus,
    settingsEntry,
    styleSignal,
    newBookRequest,
    consumeNewBookRequest,
    coverOpen,
    setCoverOpen,
    coverBookId,
    debugProbesOpen, setDebugProbesOpen,
  } = useAppCommands({
    onOpenDetails: (tab, workshop) => {
      // Под-вкладку меняем только после реального перехода: иначе deep-link в
      // скрытый раздел или отказ guard'а молча менял бы невидимое состояние.
      void changeTab('details').then(ok => {
        if (!ok) return;
        setAgentTab(tab);
        setWorkshopRequest(workshop);
      });
    },
    onMenuTab: next => void changeTab(next),
    onOpenTransfer: handleOpenTransfer,
    onOpenApiSettings: handleOpenApiSettings,
    onOpenApiStats: handleOpenApiStats,
  });

  // Стартовый пример книги: данные демо-книги и защёлка «одного раза» — в хуке.
  useSampleBookSeed();

  // Рабочее место вкладки: книга и глава из сессии (F5 — та же глава, новый
  // запуск — «Книги» без открытой книги).
  useWorkspaceSession(activeTab);

  // Зеркало рукописи: копия в OPFS (и в папку автора, если выбрана) плюс
  // кольцевые копии на завершении главы. Книга при этом пишется только через
  // `useBookStore` — зеркало читает уже собранный документ.
  useAutoMirror(currentBookId);

  // Суточная копия всего пространства в ту же папку: проверка «сегодня уже
  // снимали?» читается из папки, поэтому хук тихий и вызывается один раз.
  useDailyWorkspaceCopy();

  const showSidePanels = activeTab === 'workspace' && !zenMode;

  return (
    <div className="app-shell flex flex-col overflow-hidden bg-background font-sans text-foreground">
      {/* Верхняя навигация (скрывается в режиме фокусировки) */}
      {!zenMode && (
        <AppHeader
          activeTab={activeTab}
          onTabChange={next => void changeTab(next)}
          onOpenTransfer={handleOpenTransfer}
          onOpenApiSettings={handleOpenApiSettings}
          onOpenApiStats={handleOpenApiStats}
          zenMode={zenMode}
          onToggleZen={handleToggleZen}
          onOpenChapterNav={handleOpenChapterNav}
          showChaptersButton={panels.left === 'overlay'}
          // То же правило, что у дерева глав: вход в шапке нужен только там, где
          // панели-колонки нет вовсе (лист на узком экране). На широком экране
          // рядом с «Поиск и команды» этой кнопки нет никогда: полоса значков
          // всегда на месте и сама служит входом в разделы.
          showContextButton={panels.right === 'overlay'}
          onOpenContext={handleOpenContext}
          onOpenPalette={handleOpenPalette}
        />
      )}

      {/* Слот верхней строки рабочей зоны: во всю ширину окна **над** тремя
          колонками. Сюда `WorkspaceTopRow` монтирует `ActionBar` порталом, поэтому
          открытый раздел справа не отбирает у строки 288px. Высота фиксирована:
          один кадр, пока портал не встал, не двигает раскладку. */}
      {showSidePanels && (
        <div
          id={WORKSPACE_TOP_SLOT_ID}
          className={cn('flex shrink-0 flex-col', WORKSPACE_TOP_ROW)}
        />
      )}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Левая панель: дерево глав. Колонка или выдвижная — решает слот
            `useSidePanelMode`, а не класс ширины. */}
        {showSidePanels && panels.left === 'inline' && (
          <div
            data-testid="chapter-tree-column"
            className={cn(
              'flex shrink-0 overflow-hidden transition-[width] duration-200',
              // Парные колонки одной ширины: `PANEL_COLUMN` (288px) у обеих,
              // закрытый вид слева — рейл `PANEL_RAIL` (56px). Раньше слева было
              // 256/288, справа 320/384 — и текст главы платил за расхождение.
              sidebarCollapsed ? PANEL_RAIL : PANEL_COLUMN
            )}
          >
            {/* Сбой дерева глав не должен уносить редактор и шапку. */}
            <AppErrorBoundary variant="panel" scope="layout.sidebar">
              <ChapterTreeSidebar collapsed={sidebarCollapsed} onToggleCollapse={handleToggleSidebar} />
            </AppErrorBoundary>
          </div>
        )}

        {/* Центральная панель: редактор / раздел */}
        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {activeTab === 'workspace' && (
            <AppErrorBoundary variant="panel">
              <WritingWorkspace
                onOpenApiSettings={handleOpenApiSettings}
                onOpenApiStats={handleOpenApiStats}
                zenMode={zenMode}
                onToggleZen={handleToggleZen}
                openStyleSignal={styleSignal}
              />
            </AppErrorBoundary>
          )}

          {/* Граница ошибок на панель: сбой одной вкладки не роняет каркас.
              `key` сбрасывает застрявший фолбэк при смене вкладки. */}
          <AppErrorBoundary key={activeTab} variant="panel">
            <Suspense fallback={<PanelFallback />}>
              {activeTab === 'bible' && (
                <div className="flex-1 overflow-y-auto scrollbar-soft">
                  <BookBible />
                  <ScrollToTop label="К началу раздела" />
                </div>
              )}

              {activeTab === 'analytics' && (
                <div className="flex-1 overflow-y-auto scrollbar-soft">
                  <AnalyticsPanel focus={analyticsFocus} />
                  <ScrollToTop label="К началу раздела" />
                </div>
              )}

              {activeTab === 'details' && (
                <div className="flex-1 overflow-y-auto scrollbar-soft">
                  <AgentManager
                    initialTab={agentTab ?? undefined}
                    workshopRequest={workshopRequest}
                    onWorkshopRequestHandled={handleWorkshopRequestHandled}
                  />
                  <ScrollToTop label="К началу раздела" />
                </div>
              )}

              {activeTab === 'projects' && (
                <div className="flex-1 overflow-y-auto scrollbar-soft">
                  <ProjectManager
                    onBookSelected={handleBookSelected}
                    onOpenTransfer={() => handleOpenTransfer('export')}
                    onOpenImport={handleOpenImport}
                    onOpenExport={() => handleOpenTransfer('export', 'book')}
                    openNewBook={newBookRequest}
                    onNewBookHandled={consumeNewBookRequest}
                  />
                  <ScrollToTop label="К началу раздела" />
                </div>
              )}

              {activeTab === 'settings' && (
                <div className="flex-1 overflow-y-auto scrollbar-soft">
                  <Settings
                    onOpenApiSettings={handleOpenApiSettings}
                    onOpenApiStats={handleOpenApiStats}
                    onOpenTransfer={() => handleOpenTransfer('export')}
                    focus={settingsFocus}
                    focusEntry={settingsEntry}
                  />
                  <ScrollToTop label="К началу раздела" />
                </div>
              )}
            </Suspense>
          </AppErrorBoundary>
        </main>

        {/* Правая панель: разделы контекста главы. Ниже `xl` она выдвигается
            поверх текста. Ширину задаёт сама панель: колонка открытого раздела
            (`PANEL_COLUMN`) плюс полоса значков (`PANEL_RAIL`); без открытого
            раздела справа остаётся только полоса, и текст главы не платит за
            пустую панель. Исчезнуть целиком область не может — полоса значков и
            есть навигация по контексту. */}
        {showSidePanels && panels.right === 'inline' && (
          <div data-testid="context-column" className="flex shrink-0 overflow-hidden">
            <AppErrorBoundary variant="panel" scope="layout.context">
              <ContextPanel
                onOpenFinale={() => emitAppCommand({ type: 'open-finale', step: 'mode' })}
              />
            </AppErrorBoundary>
          </div>
        )}
      </div>

      {/* Слот полосы прогона: под тремя колонками, чтобы низ дерева, редактора и
          контекста оставался одной линией. Сам прогон живёт в
          `WritingWorkspace` — второй экземпляр хука означал бы второй прогон. */}
      {showSidePanels && <div id={WORKSPACE_DOCK_SLOT_ID} className="flex shrink-0 flex-col" />}

      {/* Нижние вкладки телефона: главы, текст, контекст и «Ещё». В zen-режиме
          их нет — фокусировка прячет всю служебную обвязку. */}
      {isCompact && !zenMode && (
        <MobileTabBar
          activeTab={activeTab}
          onSelectTab={next => void changeTab(next)}
          onOpenChapters={handleMobileChapters}
          onOpenWorld={handleMobileWorld}
          contextOpen={contextOpen}
          onOpenTransfer={() => handleOpenTransfer('export')}
          onOpenApiSettings={handleOpenApiSettings}
          onOpenApiStats={handleOpenApiStats}
        />
      )}

      {/* Выдвижные панели для узких экранов: дерево глав и контекст. */}
      <MobilePanels
        chaptersOpen={mobileNavOpen}
        onChaptersOpenChange={setMobileNavOpen}
        showChapters={panels.left !== 'inline'}
        contextOpen={contextOpen}
        onContextOpenChange={setContextOpen}
        showContext={panels.right !== 'inline'}
        compact={isCompact}
      />

      {/* Модалки настроек и экспорта: ленивые чанки, монтируются при первом открытии.
          Общая граница: сбой отрисовки диалога не должен уносить рабочую область. */}
      <AppErrorBoundary variant="panel" scope="dialogs">
        {apiSettingsMounted && (
          <Suspense fallback={null}>
            <ApiSettingsModal open={isApiSettingsOpen} onOpenChange={setIsApiSettingsOpen} />
          </Suspense>
        )}

        {apiStatsMounted && (
          <Suspense fallback={null}>
            <ApiStatsDialog open={isApiStatsOpen} onOpenChange={setIsApiStatsOpen} />
          </Suspense>
        )}

        {transferMounted && (
          <Suspense fallback={null}>
            <TransferWizard
              open={isTransferOpen}
              onOpenChange={setIsTransferOpen}
              initialTab={transferTab}
              initialExportKind={transferExportKind}
            />
          </Suspense>
        )}

        {/* Обложка книги: один диалог на все входы (карточка книги, меню книги,
            превью в «Проектах»). Чанк грузится по первому открытию. */}
        {coverOpen && (
          <Suspense fallback={null}>
            <CoverDialog open={coverOpen} onOpenChange={setCoverOpen} bookId={coverBookId} />
          </Suspense>
        )}

        {/* Пробы отладки: входов несколько, диалог один — живёт в каркасе. */}
        {debugProbesOpen && (
          <Suspense fallback={null}>
            <ModelDebugDialog open onOpenChange={setDebugProbesOpen} />
          </Suspense>
        )}

        {/* Единственный хост подтверждений: `askConfirm()` из любого места
            рисуется здесь, чтобы диалог был один и поверх остальных слоёв. */}
        <ConfirmDialogHost />

        {/* Мастер импорта Библиотеки: открывается командой из любого места. */}
        <LibraryImportHost />

        {/* Мастер импорта сторонней книги: тоже по команде, но после записи
            уводит в рабочую зону — там уже новая книга. */}
        <BookImportHost onOpenBook={handleBookSelected} />
      </AppErrorBoundary>

      {/* Статус запросов к API вне рабочей зоны (мастер книги, саммари на
          «Проектах»): в ней оверлей смонтирован внутри `WritingWorkspace`,
          поэтому здесь он не дублируется. */}
      {activeTab !== 'workspace' && (
        <ApiActivityOverlay onOpenApiStats={handleOpenApiStats} />
      )}

      {/* Палитра команд: доступна на любой вкладке и в режиме фокусировки */}
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        activeTab={activeTab}
        zenMode={zenMode}
        onSelectTab={next => void changeTab(next)}
        onOpenApiSettings={handleOpenApiSettings}
        onOpenApiStats={handleOpenApiStats}
        onOpenTransfer={handleOpenTransfer}
        onToggleZen={handleToggleZen}
      />
    </div>
  );
};

export default Index;
