import React from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { useVolumePrefsStore } from '../../stores/useVolumePrefsStore';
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
import { emitAppCommand } from '../../utils/commandBus';
import { dailyProgress } from '../../utils/dailyProgress';
import { bookVolume, formatCounterValue } from '../../utils/volumeCounters';
import {
  BIBLE,
  CALENDAR,
  COLLAPSE,
  CONFIRM,
  DETAILS,
  PANEL_LEFT,
  SEARCH,
  SETTINGS,
  STYLE,
  TRANSFER,
  ZOOM_IN,
  ZOOM_OUT,
} from '../icons/semantics';
import { AppHeaderTabs, type AppTab } from './AppHeaderTabs';
import { bookTabs } from './appHeaderTabsConstants';
import { BackgroundTasksChip } from './BackgroundTasksChip';
import { AppearanceMenuSection } from './AppearanceMenuSection';
import { CalendarGoalsDialog } from '../analytics/CalendarGoalsDialog';
import { useErrorLogEntries } from '../../hooks/useErrorLogEntries';
import { useInterfaceMode } from '../../hooks/useInterfaceMode';

export type { AppTab };

interface AppHeaderProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  /** Открыть мастер «Импорт и экспорт». */
  onOpenTransfer: () => void;
  zenMode: boolean;
  onToggleZen: () => void;
  onOpenChapterNav: () => void;
  /**
   * Виден ли вход в общую левую панель. Считается по слоту
   * (`useSidePanelMode`), а не по ширине класса: если панель не рисуется
   * колонкой и приезжает листом, вход в неё обязан быть.
   */
  showChaptersButton: boolean;
  /** Открыть палитру команд («Поиск и команды»). */
  onOpenPalette: () => void;
  /** Левая панель показана колонкой: бренд выравнивается по оси её рейла. */
  railAligned?: boolean;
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
          'h-9 w-9 rounded-xl text-muted-foreground hover:bg-accent hover:text-foreground',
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

/**
 * Краткая сводка книги: название, жанр и сегодняшний результат в основном
 * счётчике. Живёт внутри выпадающего меню, поэтому подписка на книгу не
 * перерисовывает шапку на каждом нажатии клавиши в редакторе.
 */
const ProfileBookSummary: React.FC = () => {
  const book = useBookStore(state => state.currentBook);
  const primaryFormat = useVolumePrefsStore(state => state.formats[0] ?? 'authorSheets');
  if (!book) {
    return <div className="px-2 pb-2 text-xs text-muted-foreground">Книга не выбрана</div>;
  }
  const volume = bookVolume(book.chapters);
  const delta = dailyProgress(book).delta;
  const formatChars = (chars: number) =>
    formatCounterValue({ words: Math.round(chars / 6.2), chars }, primaryFormat);
  const deltaSign = delta > 0 ? '+' : delta < 0 ? '−' : '';
  return (
    <div className="px-2 pb-2">
      <span className="block truncate text-sm font-semibold text-foreground">{book.title}</span>
      <span className="block truncate text-xs font-normal text-muted-foreground">
        {book.genre || 'жанр не задан'}
      </span>
      <span
        data-testid="header-today-progress"
        className="mt-1 block text-2xs tabular-nums text-muted-foreground"
        title="Чистый прирост объёма книги за сегодня"
      >
        Сегодня: {deltaSign}
        {formatChars(Math.abs(delta))} · всего {formatChars(volume.chars)}
      </span>
    </div>
  );
};

/**
 * Выпадающий выбор книги в левой части шапки: текущая книга, быстрый переход
 * между книгами, «Все книги» и «Создать книгу…». Единственное выпадающее меню
 * основной навигации: разделы книги остаются видимыми вкладками.
 */
const BookSwitcher: React.FC<{
  onTabChange: (tab: AppTab) => void;
}> = ({ onTabChange }) => {
  const currentBook = useBookStore(state => state.currentBook);
  const bookList = useBookStore(state => state.bookList);
  const selectBook = useBookStore(state => state.selectBook);
  const sorted = React.useMemo(
    () => [...bookList].sort((left, right) => right.updatedAt - left.updatedAt),
    [bookList]
  );
  const title = currentBook?.title ?? 'Книга не выбрана';

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-testid="header-book-switcher"
          aria-label="Выбрать книгу"
          title="Выбрать книгу"
          className="flex min-w-0 items-center gap-1 rounded-xl border border-border/70 bg-card/60 px-2 py-1.5 text-left transition-colors hover:border-primary/25 hover:bg-accent/50"
        >
          <span
            data-testid="header-book-title"
            className="line-clamp-2 min-w-0 max-w-[min(18rem,28vw)] text-xs font-medium leading-snug text-muted-foreground"
          >
            {title}
          </span>
          <COLLAPSE className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-[70vh] w-80 overflow-y-auto rounded-2xl p-2">
        <DropdownMenuLabel className="px-2 pb-1 pt-1.5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
          Книги
        </DropdownMenuLabel>
        {sorted.length === 0 ? (
          <div className="px-2 pb-2 text-xs text-muted-foreground">В библиотеке пока пусто</div>
        ) : (
          sorted.map(meta => {
            const active = meta.id === currentBook?.id;
            return (
              <DropdownMenuItem
                key={meta.id}
                data-testid={`book-switcher-item-${meta.id}`}
                onSelect={() => {
                  if (active) return;
                  void selectBook(meta.id).then(ok => {
                    if (ok) onTabChange('workspace');
                  });
                }}
                className="gap-2 rounded-xl py-2 text-xs"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-foreground">{meta.title}</span>
                  <span className="block truncate text-2xs text-muted-foreground">
                    {meta.genre || 'жанр не задан'}
                  </span>
                </span>
                {active && <CONFIRM className="h-3.5 w-3.5 shrink-0 text-primary" />}
              </DropdownMenuItem>
            );
          })
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => onTabChange('projects')}
          data-testid="book-switcher-all"
          className="gap-2 rounded-xl py-2 text-xs"
        >
          Все книги
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => emitAppCommand({ type: 'open-new-book' })}
          data-testid="book-switcher-create"
          className="gap-2 rounded-xl py-2 text-xs"
        >
          Создать книгу…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

const AppHeaderComponent: React.FC<AppHeaderProps> = ({
  activeTab,
  onTabChange,
  onOpenTransfer,
  zenMode,
  onToggleZen,
  onOpenChapterNav,
  showChaptersButton,
  onOpenPalette,
  railAligned = false,
}) => {
  const { showAi } = useInterfaceMode();
  const [progressOpen, setProgressOpen] = React.useState(false);
  const bookTitle = useBookStore(state => state.currentBook?.title ?? null);
  const errorCount = useErrorLogEntries().length;
  const settingsActive = activeTab === 'settings' || activeTab === 'details';

  return (
    <>
    <header
      data-testid="app-header"
      className="sticky top-0 z-40 border-b border-border/80 bg-background/85 backdrop-blur-md"
    >
      <div className="grid h-12 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 px-3 sm:px-5">
        {/* Левая часть: главы, бренд → Книги, выбор текущей книги. */}
        <div
          className={cn(
            'col-start-1 flex min-w-0 items-center gap-1.5',
            // Симметрия шапки важнее поля: бренд сдвигается к оси рейла
            // отрицательным полем, сама трёхколоночная сетка не смещается.
            railAligned && '-ml-0.5 sm:-ml-2.5'
          )}
        >
          {showChaptersButton && (
            <Button
              variant="ghost"
              size="icon"
              onClick={onOpenChapterNav}
              aria-label="Открыть структуру книги"
              data-testid="header-chapters"
              className="flex h-9 w-9 shrink-0 rounded-xl text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <PANEL_LEFT className="h-5 w-5" />
            </Button>
          )}

          <button
            type="button"
            onClick={() => onTabChange('projects')}
            className="group flex shrink-0 select-none items-center gap-2"
            aria-label="К списку книг"
          >
            <BrandMark className="group-hover:scale-[1.04]" />
            <span
              data-testid="brand-name"
              className="hidden text-sm font-bold tracking-tight text-foreground xl:block"
            >
              {BRAND.name}
            </span>
          </button>

          <button
            type="button"
            data-testid="app-tab-projects"
            aria-current={activeTab === 'projects' ? 'page' : undefined}
            onClick={() => onTabChange('projects')}
            className={cn(
              'hidden h-8 shrink-0 items-center rounded-lg px-2 text-xs font-medium transition-colors lg:inline-flex',
              activeTab === 'projects'
                ? 'bg-muted text-foreground'
                : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
            )}
          >
            Книги
          </button>

          <BookSwitcher onTabChange={onTabChange} />
        </div>

        {/* Центр: только разделы открытой книги — Текст · Мир · Разбор. */}
        <AppHeaderTabs
          activeTab={activeTab}
          onTabChange={onTabChange}
          tabs={bookTabs()}
          navTestId="app-nav-desktop"
          className="col-start-2 hidden min-w-0 md:flex"
        />

        {/* Правая часть: поиск, фокус, настройки и меню профиля. */}
        <div className="col-start-3 flex min-w-0 shrink-0 items-center justify-end gap-1.5">
          {showAi && <BackgroundTasksChip />}
          <button
            onClick={onOpenPalette}
            aria-label="Поиск и команды"
            title="Поиск и команды"
            className="flex h-8 items-center gap-2 rounded-xl border border-border bg-card/70 px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/25 hover:text-foreground dark:hover:border-primary/30"
          >
            <SEARCH className="h-3.5 w-3.5 text-primary" />
            <span className="hidden 2xl:inline">Поиск и команды</span>
          </button>

          <IconButton
            label={zenMode ? 'Выйти из фокуса' : 'Режим фокусировки'}
            onClick={onToggleZen}
          >
            {zenMode ? <ZOOM_OUT className="h-5 w-5" /> : <ZOOM_IN className="h-5 w-5" />}
          </IconButton>

          <button
            type="button"
            data-testid="app-tab-settings"
            aria-label="Настройки"
            title="Настройки"
            aria-current={settingsActive ? 'page' : undefined}
            onClick={() => onTabChange('settings')}
            className={cn(
              'relative flex h-8 items-center gap-1.5 rounded-xl px-2 text-xs font-medium transition-colors',
              settingsActive
                ? 'bg-muted text-foreground'
                : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
            )}
          >
            <SETTINGS className="h-4 w-4" />
            <span className="hidden xl:inline">Настройки</span>
            {errorCount > 0 && (
              <span
                aria-hidden="true"
                title={`В журнале ошибок ${errorCount} записей за сессию`}
                data-testid="settings-tab-error-dot"
                className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-warning"
              />
            )}
          </button>

          {/* Профиль: книга, календарь и цели, сохранение/загрузка, ссылка на оформление. */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                aria-label="Меню книги и настроек"
                data-testid="header-profile-menu"
                className={cn(
                  'relative flex h-9 w-9 items-center justify-center rounded-full text-xs font-semibold shadow-sm transition-transform hover:scale-[1.03]',
                  'bg-muted-foreground text-background dark:bg-muted-foreground/30 dark:text-foreground'
                )}
              >
                {(bookTitle?.[0] || 'A').toUpperCase()}
              </button>
            </DropdownMenuTrigger>

            <DropdownMenuContent align="end" className="w-72 rounded-2xl p-2">
              <DropdownMenuLabel className="px-2 pb-1 pt-1.5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                Книга
              </DropdownMenuLabel>
              <ProfileBookSummary />

              <DropdownMenuSeparator />

              <DropdownMenuItem
                onClick={() => setProgressOpen(true)}
                data-testid="header-calendar-goals"
                className="gap-2.5 rounded-xl py-2 cursor-pointer"
              >
                <CALENDAR className="h-4 w-4 text-muted-foreground" />
                <span>Календарь и цели…</span>
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={() => onOpenTransfer()}
                className="gap-2.5 rounded-xl py-2 cursor-pointer"
              >
                <TRANSFER className="h-4 w-4 text-muted-foreground" />
                <span>Загрузить или сохранить…</span>
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={() => emitAppCommand({ type: 'open-book-import' })}
                data-testid="header-book-import"
                className="gap-2.5 rounded-xl py-2 cursor-pointer"
              >
                <BIBLE className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="flex-1">Загрузить рукопись…</span>
              </DropdownMenuItem>

              <DropdownMenuSeparator />

              <DropdownMenuLabel className="px-2 pb-1 pt-1.5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                Тема
              </DropdownMenuLabel>
              <AppearanceMenuSection />

              <DropdownMenuItem
                data-testid="header-open-complexity"
                onClick={() =>
                  emitAppCommand({ type: 'open-settings', section: 'interface', entry: 'complexity' })
                }
                className="gap-2.5 rounded-xl py-2 cursor-pointer"
              >
                <DETAILS className="h-4 w-4 text-muted-foreground" />
                <span>Режим отображения…</span>
              </DropdownMenuItem>

              <DropdownMenuItem
                data-testid="header-open-appearance"
                onClick={() =>
                  emitAppCommand({ type: 'open-settings', section: 'interface', entry: 'appearance' })
                }
                className="gap-2.5 rounded-xl py-2 cursor-pointer"
              >
                <STYLE className="h-4 w-4 text-muted-foreground" />
                <span>Все настройки оформления…</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
    <CalendarGoalsDialog open={progressOpen} onOpenChange={setProgressOpen} />
    </>
  );
};

/** Шапка зависит только от пропсов и своих селекторов — защищаем от лишних перерисовок страницы. */
export const AppHeader = React.memo(AppHeaderComponent);
