/**
 * Разделы и действия палитры команд (`Ctrl/Cmd+K`).
 *
 * Разделы берутся из единственного реестра шапки — `TABS` в
 * `layout/appHeaderTabsConstants.ts`: палитра обязана показывать ровно те же шесть
 * разделов, что и шапка (иначе «Настройки» и «Книги» живут в двух списках и
 * расходятся). Страж — `components/command/__tests__/paletteSections.test.ts`.
 *
 * Файл отдельный от хука: сам хук собирает главы и агентов из сторов, а этот
 * модуль — статическая карта навигации, действий и сервисных входов. Три группы
 * не смешиваются: «Действия» — работа с книгой, «Настройки и сервис» — состояние
 * приложения и его версия.
 */
import type { LucideIcon } from 'lucide-react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Bot,
  Download,
  FilePlus,
  GitBranch,
  Info,
  KeyRound,
  Library,
  Maximize2,
  MessageSquare,
  Moon,
  Plus,
  RefreshCw,
  Settings2,
  Sun,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import { visibleTabs } from '../layout/appHeaderTabsConstants';
import { SETTINGS_ENTRIES, SETTINGS_SECTIONS } from '../../data/settingsRegistry';
import type { AppTab } from '../layout/AppHeader';
import type { UiMode } from '../../utils/uiMode';
import { emitAppCommand, type DetailsTab } from '../../utils/commandBus';
import { APP_VERSION } from '../../data/appReleases';
import { useUpdateStore } from '../../stores/useUpdateStore';
import type { ExportKind, TransferTab } from '../transfer/TransferWizard';

export type PaletteGroupId = 'chapters' | 'sections' | 'agents' | 'actions' | 'settings';

export interface PaletteItem {
  id: string;
  group: PaletteGroupId;
  label: string;
  /** Пояснение под названием (например, «переключить главу»). */
  detail?: string;
  /** Реальный хоткей строки — рисуется как `kbd`-бейдж. */
  shortcut?: string;
  icon: LucideIcon;
  /** Цветной «квадратик» иконки. */
  iconClassName?: string;
  /** Дополнительные слова для поиска (id агента, жанровые подсказки). */
  keywords?: string;
  disabled?: boolean;
  disabledReason?: string;
  run: () => void;
}

export interface PaletteNavigationOptions {
  activeTab: AppTab;
  /**
   * Режим интерфейса: в простом палитра не предлагает скрытые разделы
   * («Аналитика», «Детали» с их под-вкладками) и статистику расходов.
   */
  mode: UiMode;
  onSelectTab: (tab: AppTab) => void;
  onOpenApiSettings: () => void;
  onOpenApiStats: () => void;
  /** Мастер «Импорт и экспорт» на нужной вкладке (и типе выгрузки). */
  onOpenTransfer: (tab: TransferTab, kind?: ExportKind) => void;
  onToggleZen: () => void;
  zenMode: boolean;
  hasKey: boolean;
  /** Открыта ли книга: без неё создание главы и экспорт книги недоступны. */
  hasBook: boolean;
  /** Открыть мастер создания книги (живёт в разделе «Книги»). */
  onOpenNewBook: () => void;
  /** Добавить главу в открытую книгу и перейти в рабочую зону. */
  onCreateChapter: () => void;
  /** Забыть ключи API — с тем же подтверждением, что в «Настройках». */
  onForgetKeys: () => void;
  /** Текущая тема: подпись показывает состояние, а не действие. */
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  /** Текущий режим редактора: подпись показывает состояние. */
  editorMode: 'rich' | 'markup';
  onToggleEditorMode: () => void;
}

/** Под-вкладки раздела «Детали»: в шапке их не видно, в палитре — да. */
const DETAIL_TABS: Array<{ tab: DetailsTab; label: string; icon: LucideIcon; keywords: string }> = [
  { tab: 'pipelines', label: 'Пайплайны', icon: GitBranch, keywords: 'этапы пресет пайплайн' },
  { tab: 'agents', label: 'Агенты', icon: Bot, keywords: 'агенты модели настройка этапа' },
  { tab: 'library', label: 'Библиотека', icon: Library, keywords: 'авторы жанры стили каталог' },
  {
    tab: 'external',
    label: 'Промпт-мастерская',
    icon: MessageSquare,
    keywords: 'промпт чат мастерская внешний',
  },
];

/** Разделы шапки (из `TABS`) и под-вкладки «Деталей». */
export function buildSectionItems(options: PaletteNavigationOptions): PaletteItem[] {
  const { activeTab, onSelectTab, mode } = options;

  const items: PaletteItem[] = visibleTabs(mode).map(section => ({
    id: `section:${section.id}`,
    group: 'sections',
    label: section.label,
    detail: section.id === activeTab ? 'Текущий раздел' : 'перейти в раздел',
    icon: section.icon,
    keywords: `раздел ${section.label}`,
    run: () => onSelectTab(section.id),
  }));

  // Под-вкладки «Деталей» — тонкости: в простом режиме раздела нет вовсе.
  if (mode !== 'expert') return items;

  for (const item of DETAIL_TABS) {
    items.push({
      id: `section:details:${item.tab}`,
      group: 'sections',
      label: item.label,
      detail: 'Детали → под-вкладка',
      icon: item.icon,
      keywords: `раздел детали ${item.keywords}`,
      run: () => emitAppCommand({ type: 'open-agent-tab', tab: item.tab }),
    });
  }

  return items;
}

/** Причина отказа строки: у недоступного входа она объясняет, что открыть. */
function missingBook(hasBook: boolean): string | undefined {
  return hasBook ? undefined : 'Нет открытой книги';
}

/**
 * Действия с книгой: создать, добавить главу, выгрузить, импортировать, свернуть
 * панели. Порядок — от «самое частое» к «самое редкое».
 */
export function buildActionItems(options: PaletteNavigationOptions): PaletteItem[] {
  const {
    hasBook,
    onOpenNewBook,
    onCreateChapter,
    onOpenTransfer,
    onToggleZen,
    zenMode,
  } = options;

  const noBook = missingBook(hasBook);

  return [
    {
      id: 'action:new-book',
      group: 'actions',
      label: 'Создать книгу…',
      detail: hasBook ? 'Новая книга или рассказ' : 'Первая книга',
      icon: Plus,
      keywords: 'создать новая книга рассказ мастер',
      run: onOpenNewBook,
    },
    {
      id: 'action:new-chapter',
      group: 'actions',
      label: 'Создать главу',
      detail: noBook ?? 'Добавить главу в открытую книгу',
      icon: FilePlus,
      keywords: 'создать глава добавить новая глава',
      disabled: !hasBook,
      disabledReason: noBook,
      run: onCreateChapter,
    },
    {
      id: 'action:export-book',
      group: 'actions',
      label: 'Экспорт книги целиком…',
      detail: noBook ?? 'Рукопись в выбранном формате',
      icon: Download,
      keywords: 'экспорт выгрузка рукопись книга целиком docx fb2 epub',
      disabled: !hasBook,
      disabledReason: noBook,
      run: () => onOpenTransfer('export', 'book'),
    },
    {
      id: 'action:book-import',
      group: 'actions',
      label: 'Импорт книги из файла…',
      detail: 'Сторонняя рукопись: главы, анализ и новая книга',
      icon: BookOpen,
      keywords: 'импорт книга файл рукопись fb2 epub docx',
      run: () => emitAppCommand({ type: 'open-book-import' }),
    },
    {
      id: 'action:transfer-export',
      group: 'actions',
      label: 'Экспорт и бэкапы…',
      detail: 'Рукопись, JSON книги и резервная копия рабочего пространства',
      icon: Download,
      keywords: 'экспорт выгрузка бэкап резервная копия рукопись',
      run: () => onOpenTransfer('export'),
    },
    {
      id: 'action:transfer-import',
      group: 'actions',
      label: 'Импорт бэкапа…',
      detail: 'Восстановить книги и настройки из файла',
      icon: Upload,
      keywords: 'импорт бэкап восстановить json',
      run: () => onOpenTransfer('import'),
    },
    {
      id: 'action:zen',
      group: 'actions',
      label: zenMode ? 'Выйти из фокуса' : 'Режим фокусировки',
      detail: zenMode ? 'Вернуть шапку и панели' : 'Только редактор, без панелей',
      shortcut: zenMode ? 'Esc' : undefined,
      icon: Maximize2,
      keywords: 'фокус zen режим',
      run: onToggleZen,
    },
  ];
}

/**
 * Записи реестра настроек, у которых в палитре уже есть своя строка: дублировать
 * вход нельзя — «Журнал ошибок» один, а не два. Остальные карточки страницы
 * попадают в палитру из реестра (`data/settingsRegistry.ts`), поэтому «найти
 * настройку» в «Настройках» и в палитре отвечают одинаково.
 */
const ENTRIES_WITH_OWN_ROW = new Set(['api-stats', 'errors', 'about']);

/**
 * Карточки страницы настроек как результаты палитры.
 *
 * Берём только маршруты-якоря: записи с командой ведут в «Детали» и диалоги, где
 * у палитры уже есть собственные строки (под-вкладки и сервисные входы).
 * `expertOnly`-записи в простом режиме не предлагаются — как и в поиске.
 */
function buildSettingCardItems(mode: UiMode): PaletteItem[] {
  return SETTINGS_ENTRIES.filter(
    entry =>
      entry.route.kind === 'anchor' &&
      !ENTRIES_WITH_OWN_ROW.has(entry.id) &&
      (mode === 'expert' || !entry.expertOnly)
  ).map(entry => {
    const sectionTitle =
      SETTINGS_SECTIONS.find(section => section.id === entry.section)?.title ?? 'Настройки';
    return {
      id: `setting:${entry.id}`,
      group: 'settings' as const,
      label: entry.title,
      detail: `Настройки → ${sectionTitle}`,
      icon: Settings2,
      keywords: `настройки настройка ${entry.keywords.join(' ')}`,
      run: () =>
        emitAppCommand({ type: 'open-settings', section: entry.section, entry: entry.id }),
    };
  });
}

/**
 * Настройки и сервис: ключи, статистика, журнал ошибок, версия, тема и режим
 * редактора плюс карточки страницы настроек из реестра. У тумблеров подпись
 * называет **текущее** состояние — палитра читается как «что сейчас», а не как
 * загадка «переключить на что?».
 */
export function buildSettingsItems(options: PaletteNavigationOptions): PaletteItem[] {
  const {
    hasKey,
    mode,
    onOpenApiSettings,
    onOpenApiStats,
    onForgetKeys,
    theme,
    onToggleTheme,
    editorMode,
    onToggleEditorMode,
  } = options;

  const themeLabel = theme === 'dark' ? 'тёмная' : 'светлая';
  const modeLabel = editorMode === 'rich' ? 'стили' : 'разметка';
  // Статистика токенов — тонкость: в простом режиме её нет ни в настройках,
  // ни в палитре.
  const showStats = mode === 'expert';

  return [
    {
      id: 'settings:api',
      group: 'settings',
      label: 'Ключи и модели API…',
      detail: hasKey ? 'Провайдер настроен' : 'Ключ не задан',
      icon: KeyRound,
      keywords: 'настройки ключ провайдер api модель',
      run: onOpenApiSettings,
    },
    ...(showStats
      ? [
          {
            id: 'settings:stats',
            group: 'settings' as const,
            label: 'Статистика токенов…',
            detail: 'Токены, запросы и экономия',
            icon: BarChart3,
            keywords: 'расходы статистика токены экономия журнал',
            run: onOpenApiStats,
          },
        ]
      : []),
    {
      id: 'settings:forget-keys',
      group: 'settings',
      label: 'Забыть ключи API…',
      detail: hasKey ? 'Удалить сохранённые ключи с устройства' : 'Нет сохранённого ключа',
      icon: Trash2,
      keywords: 'забыть удалить ключи сброс очистить',
      disabled: !hasKey,
      disabledReason: hasKey ? undefined : 'Нет сохранённого ключа',
      run: onForgetKeys,
    },
    {
      id: 'settings:errors',
      group: 'settings',
      label: 'Журнал ошибок',
      detail: 'Сбои и деградации за сессию',
      icon: AlertTriangle,
      keywords: 'журнал ошибки сбои лог диагностика',
      run: () => emitAppCommand({ type: 'open-settings', section: 'errors' }),
    },
    {
      id: 'settings:version',
      group: 'settings',
      label: 'Заметки о версии',
      detail: `v${APP_VERSION} · что нового`,
      icon: Info,
      keywords: 'версия релиз история новое обновление заметки',
      run: () => emitAppCommand({ type: 'open-settings', section: 'about', entry: 'about' }),
    },
    {
      id: 'settings:update-check',
      group: 'settings',
      label: 'Проверить обновления приложения',
      detail: 'Узнать, вышла ли новая версия',
      icon: RefreshCw,
      keywords: 'обновление обновления проверить версия апдейт',
      run: () => {
        void useUpdateStore.getState().check({ force: true });
        emitAppCommand({ type: 'open-settings', section: 'about', entry: 'update' });
      },
    },
    // Установка живёт внутри карточки «Обновления приложения»: отдельной
    // строки «Установить приложение» нет — второй вход к одному действию.

    {
      id: 'settings:theme',
      group: 'settings',
      label: `Тема: ${themeLabel}`,
      detail: `Переключить на ${theme === 'dark' ? 'светлую' : 'тёмную'}`,
      icon: theme === 'dark' ? Moon : Sun,
      keywords: 'тема оформление светлая тёмная ночной режим',
      run: onToggleTheme,
    },
    {
      id: 'settings:editor-mode',
      group: 'settings',
      label: `Режим редактора: ${modeLabel}`,
      detail: `Переключить на ${editorMode === 'rich' ? 'разметку' : 'стили'}`,
      icon: Type,
      keywords: 'редактор режим стили разметка wysiwyg',
      run: onToggleEditorMode,
    },
    ...buildSettingCardItems(mode),
  ];
}
