import React from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { useApiStatsStore } from '../../stores/useApiStatsStore';
import { Button } from '../ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '../ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { BRAND } from '../../utils/brand';
import { BrandMark } from './BrandMark';
import { formatTokens, sourceLabel, tokenTitle } from '../../utils/tokenFormat';
import { countLabel } from '../../utils/pluralize';
import { emitAppCommand } from '../../utils/commandBus';
import {
  ANALYTICS,
  BIBLE,
  COST,
  ENERGY,
  KEY,
  PANEL_LEFT,
  PANEL_RIGHT,
  SEARCH,
  TRANSFER,
  ZOOM_IN,
  ZOOM_OUT,
} from '../icons/semantics';
import { AppHeaderTabs, type AppTab } from './AppHeaderTabs';
import { AppearanceMenuSection } from './AppearanceMenuSection';
import { BackgroundTasksChip } from './BackgroundTasksChip';
import { useUiMode } from '../../hooks/useUiMode';

export type { AppTab };

interface AppHeaderProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  /** Открыть мастер «Импорт и экспорт». */
  onOpenTransfer: () => void;
  onOpenApiSettings: () => void;
  onOpenApiStats?: () => void;
  zenMode: boolean;
  onToggleZen: () => void;
  onOpenChapterNav: () => void;
  /**
   * Видна ли кнопка «Главы». Считается по слоту панели
   * (`useSidePanelMode`), а не по ширине класса: если дерево глав не рисуется
   * колонкой, вход в него обязан быть.
   */
  showChaptersButton: boolean;
  /**
   * Виден ли **вход** в «Контекст главы» — правило то же, что у дерева глав:
   * кнопка нужна только там, где панели-колонки нет вовсе и она приезжает
   * листом (`overlay`). На широком экране полоса значков всегда на месте и сама
   * служит входом в разделы; правую область нельзя спрятать целиком, поэтому
   * «вернуть спрятанное» — не задача шапки.
   */
  showContextButton: boolean;
  onOpenContext: () => void;
  /** Открыть палитру команд («Поиск и команды»). */
  onOpenPalette: () => void;
}

const IconButton: React.FC<{
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
}> = ({ label, onClick, children, className }) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        onClick={onClick}
        className={cn(
          'h-9 w-9 rounded-xl text-muted-foreground hover:text-zinc-900 dark:text-muted-foreground dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800',
          className
        )}
      >
        {children}
      </Button>
    </TooltipTrigger>
    <TooltipContent side="bottom" className="text-xs">
      {label}
    </TooltipContent>
  </Tooltip>
);

const AppHeaderComponent: React.FC<AppHeaderProps> = ({
  activeTab,
  onTabChange,
  onOpenTransfer,
  onOpenApiSettings,
  onOpenApiStats,
  zenMode,
  onToggleZen,
  onOpenChapterNav,
  showChaptersButton,
  showContextButton,
  onOpenContext,
  onOpenPalette,
}) => {
  // Точечные подписки: шапке нужны только название и жанр книги, а не вся книга.
  const bookTitle = useBookStore(state => state.currentBook?.title ?? null);
  const bookGenre = useBookStore(state => state.currentBook?.genre ?? null);
  const getActiveConfig = useSettingsStore(state => state.getActiveConfig);
  const hasKeyForProvider = useSettingsStore(state => state.hasKeyForProvider);
  const totalTokens = useApiStatsStore(state => state.totalTokens);
  const promptTokens = useApiStatsStore(state => state.promptTokens);
  const completionTokens = useApiStatsStore(state => state.completionTokens);
  const totalRequests = useApiStatsStore(state => state.totalRequests);
  // Простой режим убирает из меню профиля статистику и расход токенов.
  // Переключатель режима живёт в разделе «Оформление» этого же меню.
  const { isExpert } = useUiMode();

  const primary = getActiveConfig();
  const isKeyReady = hasKeyForProvider(primary.provider);

  return (
    <header
      data-testid="app-header"
      className="sticky top-0 z-40 border-b border-zinc-200/80 dark:border-zinc-800/80 bg-white/85 dark:bg-zinc-950/85 backdrop-blur-md"
    >
      <div className="flex h-12 items-center gap-2 px-3 sm:px-5">
        {/* Левая часть: меню глав, логотип, книга. Кнопка «Главы» видна всегда,
            когда дерево глав не отрисовано колонкой (решает слот панели, а не
            ширина класса — иначе на 900px вход в главы пропадал). */}
        {showChaptersButton && (
          <Button
            variant="ghost"
            size="icon"
            onClick={onOpenChapterNav}
            aria-label="Открыть структуру книги"
            data-testid="header-chapters"
            className="flex h-9 w-9 shrink-0 rounded-xl text-muted-foreground hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            {/* Пара к иконке правой панели (`PANEL_RIGHT`): вход в панели читается
                как «левая/правая», а не «меню/правая». */}
            <PANEL_LEFT className="h-5 w-5" />
          </Button>
        )}

        <button
          onClick={() => onTabChange('projects')}
          className="group flex shrink-0 select-none items-center gap-2.5"
          aria-label="К списку книг"
        >
          <BrandMark className="group-hover:scale-[1.04]" />
          <span
            data-testid="brand-name"
            className="hidden sm:block text-sm font-bold tracking-tight text-zinc-900 dark:text-zinc-50"
          >
            {BRAND.name}
          </span>
        </button>

        {bookTitle && (
          // На телефоне название книги — единственное, что объясняет контекст:
          // шапка остаётся одной строкой 48px, подпись бренда скрыта.
          <div className="hidden lg:flex phone:flex items-center gap-2 pl-3 ml-1 border-l border-zinc-200 dark:border-zinc-800 min-w-0">
            {/* Только чтение: правка названия живёт в карточке списка «Книги»
                (`projects/CardTitleEditor.tsx`) — в шапке на 768–1023 px её не
                видно, а вход один. Название целиком, если влезает; длинное —
                максимум две строки (прежняя обрезка по 220px/8rem резала даже
                короткие названия). */}
            <span
              data-testid="header-book-title"
              className="line-clamp-2 max-w-[min(22rem,45vw)] min-w-0 text-xs font-medium leading-snug text-zinc-600 dark:text-zinc-300"
            >
              {bookTitle}
            </span>
          </div>
        )}

        {/* Центр: десктопные вкладки. На узком десктопе (lg–xl) ряд сжимается и
            прокручивается — правый кластер кнопок при этом остаётся видимым. */}
        <AppHeaderTabs
          activeTab={activeTab}
          onTabChange={onTabChange}
          navTestId="app-nav-desktop"
          className="ml-2 hidden min-w-0 lg:flex"
        />

        <div className="flex-1" />

        {/* Правая часть: не сжимается и не уезжает за край. */}
        <div className="flex shrink-0 items-center gap-1.5">
          {/* Фоновые операции: видно, что работа идёт, даже когда модалка закрыта. */}
          <BackgroundTasksChip />
          {/* Триггер палитры команд: нужен там, где нет хоткея Ctrl/Cmd+K (тач). */}
          <button
            onClick={onOpenPalette}
            aria-label="Поиск и команды"
            title="Поиск и команды"
            className="flex h-8 items-center gap-2 rounded-xl border border-zinc-200 bg-white/70 px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/25 hover:text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900/70 dark:text-muted-foreground dark:hover:border-primary/30 dark:hover:text-zinc-100"
          >
            <SEARCH className="h-3.5 w-3.5 text-primary" />
            <span className="hidden sm:inline">Поиск и команды</span>
          </button>

          {/* Вход в «Контекст главы» — **только** лист на узком экране, где панели
              справа физически нет; парная кнопка к «Открыть структуру книги».
              На широком экране (колонка) её нет никогда: полоса значков всегда на
              месте и сама служит входом в разделы, а второй вход к тому же
              действию — это дубль. Активного состояния у кнопки нет: она не
              переключатель, а дверь. */}
          {activeTab === 'workspace' && showContextButton && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Открыть «Контекст главы»"
                  onClick={onOpenContext}
                  data-testid="header-context"
                  className="flex h-9 w-9 shrink-0 rounded-xl text-muted-foreground hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                >
                  <PANEL_RIGHT className="h-5 w-5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="text-xs">
                Открыть „Контекст главы“
              </TooltipContent>
            </Tooltip>
          )}

          {/* Единственная точка входа в Zen-режим: иконка в шапке (плюс Esc и плавающий выход). */}
          <IconButton
            label={zenMode ? 'Выйти из фокуса' : 'Режим фокусировки'}
            onClick={onToggleZen}
          >
            {zenMode ? <ZOOM_OUT className="h-5 w-5" /> : <ZOOM_IN className="h-5 w-5" />}
          </IconButton>

          {/* Профиль */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                aria-label="Меню книги и настроек"
                data-testid="header-profile-menu"
                className={cn(
                  'relative h-9 w-9 rounded-full flex items-center justify-center text-xs font-semibold shadow-sm transition-transform hover:scale-[1.03]',
                  isKeyReady
                    ? 'bg-primary text-primary-foreground' // design-allow: аватар — индикатор ключа, не состояние выбора
                    : 'bg-zinc-400 text-white dark:bg-zinc-600'
                )}
              >
                {(bookTitle?.[0] || 'A').toUpperCase()}
                {/* Точка статуса ключа. Раньше «нет ключа» было `bg-warning/10` —
                    на тёмном фоне 10 % прозрачности просто не видно. Теперь
                    сплошной цвет и кольцо под цвет фона, чтобы точка читалась и
                    отделялась от аватара в обеих темах. */}
                <span
                  role="img"
                  aria-label={isKeyReady ? 'Ключ API на месте' : 'Ключ API не задан'}
                  title={isKeyReady ? 'Ключ API на месте' : 'Ключ API не задан'}
                  data-testid="profile-key-status"
                  className={cn(
                    'absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-background',
                    isKeyReady ? 'bg-success' : 'bg-warning'
                  )}
                />
              </button>
            </DropdownMenuTrigger>

            <DropdownMenuContent align="end" className="w-72 rounded-2xl p-2">
              {/* 1. Проект */}
              <DropdownMenuLabel className="px-2 pt-1.5 pb-1 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                Проект
              </DropdownMenuLabel>
              {bookTitle ? (
                <div className="px-2 pb-2">
                  <span className="block truncate text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                    {bookTitle}
                  </span>
                  <span className="block truncate text-xs font-normal text-muted-foreground">
                    {bookGenre || 'жанр не задан'}
                  </span>
                </div>
              ) : (
                <div className="px-2 pb-2 text-xs text-muted-foreground">Книга не выбрана</div>
              )}

              <DropdownMenuSeparator />

              {/* 2. Метрики: два ряда, без лишних подписей. Тонкость — в простом
                  режиме блока нет вовсе (не «пустой заголовок»): токены
                  остаются в «Статистике токенов» и в настройках сервиса.
                  Разделитель живёт вместе с блоком, чтобы в простом режиме не
                  оставалось двойной линии. */}
              {isExpert && (
                <div data-testid="header-metrics">
                  <DropdownMenuLabel className="px-2 pt-1.5 pb-1 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Метрики
                  </DropdownMenuLabel>
                  <div className="flex flex-col gap-1 px-2 pb-2">
                    <div
                      className="flex items-center gap-1.5 text-xs"
                      title={tokenTitle(totalTokens)}
                      data-testid="header-metrics-tokens"
                    >
                      <ENERGY className="h-3.5 w-3.5 shrink-0 fill-warning text-warning" />
                      <span className="font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                        {formatTokens(totalTokens)} токенов
                      </span>
                      <span className="text-zinc-300 dark:text-zinc-700">·</span>
                      <span className="text-muted-foreground dark:text-muted-foreground">
                        {countLabel(totalRequests, ['запрос', 'запроса', 'запросов'])}
                      </span>
                    </div>
                    {/* Второй ряд — те же токены, но разложенные: вход и ответ
                        считаются отдельно, поэтому «сколько ушло на контекст, а
                        сколько модель написала» видно без открытия статистики. */}
                    <div
                      className="flex items-center gap-1.5 text-xs text-muted-foreground dark:text-muted-foreground"
                      title={`${tokenTitle(promptTokens)} ${sourceLabel('input')} · ${tokenTitle(completionTokens)} ${sourceLabel('output')}`}
                      data-testid="header-metrics-split"
                    >
                      <COST className="h-3.5 w-3.5 shrink-0 text-success" />
                      <span>Токенов:</span>
                      <span className="font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                        {formatTokens(promptTokens)} {sourceLabel('input')} ·{' '}
                        {formatTokens(completionTokens)} {sourceLabel('output')}
                      </span>
                    </div>
                  </div>
                  <DropdownMenuSeparator />
                </div>
              )}

              {/* 3. Действия */}
              <DropdownMenuLabel className="px-2 pt-1.5 pb-1 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                Действия
              </DropdownMenuLabel>

              <DropdownMenuItem
                onClick={onOpenApiSettings}
                className="gap-2.5 rounded-xl py-2 cursor-pointer"
              >
                <KEY className="h-4 w-4 text-muted-foreground" />
                <span className="flex-1">Ключи и модели API</span>
                {isKeyReady ? (
                  <span className="text-2xs font-medium text-success">
                    {primary.provider.toUpperCase()}
                  </span>
                ) : (
                  <span className="text-2xs font-medium text-warning">не задан</span>
                )}
              </DropdownMenuItem>

              {/* Статистика токенов — тонкость: в простом режиме входа нет. */}
              {onOpenApiStats && isExpert && (
                <DropdownMenuItem
                  onClick={onOpenApiStats}
                  className="gap-2.5 rounded-xl py-2 cursor-pointer"
                >
                  <ANALYTICS className="h-4 w-4 text-muted-foreground" />
                  <span>Статистика токенов</span>
                </DropdownMenuItem>
              )}

              <DropdownMenuItem
                // Обёртка обязательна: без неё React отдаёт в первый аргумент
                // объект события и мастер открывается не на той вкладке.
                onClick={() => onOpenTransfer()}
                className="gap-2.5 rounded-xl py-2 cursor-pointer"
              >
                <TRANSFER className="h-4 w-4 text-muted-foreground" />
                <span>Импорт и экспорт…</span>
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={() => emitAppCommand({ type: 'open-book-import' })}
                data-testid="header-book-import"
                className="gap-2.5 rounded-xl py-2 cursor-pointer"
              >
                <BIBLE className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="flex-1">Импорт книги из файла…</span>
              </DropdownMenuItem>

              <DropdownMenuSeparator />

              {/* 4. Оформление: один раздел с тремя осями (тема, режим, раскладка).
                  Полный подписанный выбор — «Настройки → Интерфейс». */}
              <DropdownMenuLabel className="px-2 pt-1.5 pb-1 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                Оформление
              </DropdownMenuLabel>
              <AppearanceMenuSection />
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Вкладки под шапкой — только на планшете (768–1023). На телефоне их
          заменяют нижние вкладки `MobileTabBar`, иначе шапка занимала бы ~110px. */}
      <AppHeaderTabs
        activeTab={activeTab}
        onTabChange={onTabChange}
        compact
        navTestId="app-nav-compact"
        className="border-t border-zinc-100 px-2 dark:border-zinc-900 lg:hidden phone:hidden"
      />
    </header>
  );
};

/** Шапка зависит только от пропсов и своих селекторов — защищаем от лишних перерисовок страницы. */
export const AppHeader = React.memo(AppHeaderComponent);
