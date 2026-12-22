/**
 * Мини-шина команд между палитрой (Command Palette) и рабочей зоной, где живёт
 * запуск агентов (`WritingWorkspace`).
 *
 * Палитра может находиться на другой вкладке: она сначала переключает приложение
 * на «Написание», а команда ждёт в очереди до первого подписчика. Как только
 * воркспейс монтируется и подписывается — накопленные команды доставляются.
 */
import type { LibraryImportRequest } from '../types/libraryImport';
import type { PromptWorkshopRequest } from '../types/promptWorkshop';

/**
 * Вкладки раздела «Детали», между которыми можно переключать deep-link'ом.
 *
 * Настройки интерфейса (счётчики объёма, режим редактора) живут в отдельном
 * разделе «Настройки» — deep-link туда идёт командой `open-settings`.
 */
export type DetailsTab = 'agents' | 'pipelines' | 'external' | 'library';

interface RunAgentCommand {
  type: 'run-agent';
  agentId: string;
}

interface SwitchChapterCommand {
  type: 'switch-chapter';
  chapterId: string;
}

interface OpenAgentTabCommand {
  type: 'open-agent-tab';
  tab: DetailsTab;
  /**
   * Предвыбранный агент на вкладке «Агенты» — «Показать у агента» из чек-листа
   * качества промптов. На других вкладках не используется.
   */
  agentId?: string;
  /**
   * Deep-link внутрь «Промпт-мастерской»: под-вкладка и цель шаблона обёртки.
   * Без него открывается та под-вкладка, на которой мастерская была.
   */
  workshop?: PromptWorkshopRequest;
}

/**
 * Открыть мастер импорта Библиотеки. Мастер живёт на корне приложения (как
 * `TransferWizard`), поэтому запрос идёт через шину: переключение вкладки «Детали»
 * размонтировало бы мастер настройки книги и потеряло черновик.
 */
interface OpenLibraryImportCommand {
  type: 'open-library-import';
  request: LibraryImportRequest;
}

/** Открыть настройки API (нужны мастеру импорта при отсутствии ключа). */
interface OpenApiSettingsCommand {
  type: 'open-api-settings';
}

/**
 * Открыть диалог «Статистика токенов». Запись реестра настроек ведёт именно в
 * статистику, а не в карточку ключей, с которой её раньше открывали: поиск
 * «токены» должен показывать то, что обещает подпись.
 */
interface OpenApiStatsCommand {
  type: 'open-api-stats';
}

/**
 * Открыть нативную панель «Локальные модели»: адрес сервера, список моделей и
 * тест-чат. Панель монтируется в каркасе страницы (как диалог ключей), поэтому
 * вход из карточки настроек и из поиска идёт через шину — второго экземпляра
 * быть не должно.
 */
interface OpenLocalModelsCommand {
  type: 'open-local-models';
}

/**
 * Открыть «Объём и число глав» — модал с теми же полями, что в подменю «Стиль и
 * объём». Нужен аудиту промпта: расхождение объёма лечится именно там, в одном
 * месте.
 */
interface OpenVolumeSettingsCommand {
  type: 'open-volume-settings';
}

/**
 * Открыть историю версий текста активной главы. Диалог и состояние откатов
 * живут в `ChapterEditor`, а пункт меню — в строке действий: состояние не тащим.
 */
interface OpenChapterHistoryCommand {
  type: 'open-chapter-history';
}

/**
 * Открыть чат-паспорт главы: «промпт → ответ → применить». Нужен после записи
 * прозы при внешнем канале: паспорт (название, итог, идеи) собирается в чате,
 * а не тихим вызовом API. `chapterId` — глава, к которой относится паспорт:
 * пока диалог открыт, автор мог переключиться на другую.
 */
interface OpenChapterMetaChatCommand {
  type: 'open-chapter-meta-chat';
  chapterId: string;
}

/** Немедленно сохранить текст активной главы, не дожидаясь автосохранения. */
interface SaveChapterNowCommand {
  type: 'save-chapter-now';
}

/** Открыть единый мастер «Импорт и экспорт» на нужной вкладке. */
interface OpenTransferCommand {
  type: 'open-transfer';
  tab: 'export' | 'import';
}

/**
 * Открыть мастер импорта сторонней книги (файл → главы → анализ → книга).
 * Мастер живёт на корне приложения, поэтому запрос идёт через шину: пункт меню
 * есть и в шапке, и в «Проектах», а экземпляр диалога должен быть один.
 */
interface OpenBookImportCommand {
  type: 'open-book-import';
}

/**
 * Открыть диалог «Дописать книгу» для конкретной книги.
 *
 * Нужен шагу «Готово» импорта: автор только что загрузил рукопись и хочет
 * продолжить её, не разыскивая карточку в списке. Диалог живёт в отдельном
 * хосте (`ContinueBookHost`), поэтому запрос идёт через шину.
 */
interface OpenContinueBookCommand {
  type: 'open-continue-book';
  bookId: string;
}

/**
 * Открыть раздел «Аналитика». `focus: 'diagnostics'` — из бейджа рабочей зоны:
 * раздел не просто открывается, а подводит к реестру причин.
 */
interface OpenAnalyticsCommand {
  type: 'open-analytics';
  focus?: 'diagnostics';
}

/**
 * Открыть раздел «Библия мира».
 *
 * Нужен фоновым операциям: сжатие описаний идёт, пока модалка закрыта, а
 * «Открыть» из индикатора и тоста обязано привести туда, где виден результат.
 */
export type BibleDeepLinkTab =
  | 'characters'
  | 'locations'
  | 'items'
  | 'plotLines'
  | 'timeline'
  | 'movement'
  | 'glossary'
  | 'style';

interface OpenWorkspaceCommand {
  type: 'open-workspace';
}

interface OpenBibleCommand {
  type: 'open-bible';
  /** Необязательный раздел «Мира», который открыть сразу. */
  tab?: BibleDeepLinkTab;
  /** Для раздела «Сюжет»: сразу открыть «Граф» или «Сцены». */
  storyView?: 'graph' | 'scenes';
}

/**
 * Открыть диалог «Причины» — тот же реестр, что в Аналитике, без ухода из
 * рабочей зоны. В простом режиме Аналитика скрыта, поэтому бейдж предупреждений
 * обязан вести сюда, а не в невидимый раздел.
 */
interface OpenBookIssuesCommand {
  type: 'open-book-issues';
}

/**
 * Открыть выбор стиля авторов (`StyleSelectorModal`). Диалог живёт в
 * `WritingWorkspace` (`setIsStyleOpen`), поэтому команда не создаёт второй
 * экземпляр модала: раздел переключает `pages/useAppCommands.ts`, а сам диалог
 * открывает рабочая зона.
 */
interface OpenStyleSelectorCommand {
  type: 'open-style-selector';
}

/**
 * Открыть диалог «Стилевые правила» (`StyleRulesDialog`). Диалог **один на
 * приложение** и живёт в рабочей зоне (`WorkspaceDialogs`), а входы разные:
 * пункт меню «…», «Собрать правила стиля» и «В стиль книги» у метки/заметки в
 * правой панели. Раньше экземпляр стоял в секции «Стиль главы», и на телефоне
 * панель в `Sheet` размонтирована — команда уходила в никуда.
 *
 * `seedText` — формулировка пункта, с карточки которого открыли диалог: она
 * отмечена, модель не вызывается. Пункт меню передаёт `undefined`.
 */
interface OpenStyleRulesCommand {
  type: 'open-style-rules';
  seedText?: string;
}

/**
 * Подсветить и прокрутить к фрагменту, отмеченному меткой стиля. Текст и
 * выделение знает только редактор (`ChapterEditor`), а карточка метки живёт в
 * правой панели — поэтому адрес фрагмента идёт командой.
 */
interface FocusStyleQuoteCommand {
  type: 'focus-style-quote';
  quote: string;
}

/**
 * Подсветить иллюстрацию главы. Панель «Иллюстрации главы» живёт в правой
 * колонке, а маркер картинки — в редакторе, поэтому адрес вложения идёт
 * командой: второй экземпляр редактора не создаётся.
 */
interface FocusIllustrationCommand {
  type: 'focus-illustration';
  assetId: string;
}

/**
 * Открыть диалог обложки. Входы разные (карточка книги, меню книги в шапке,
 * превью в «Проектах»), а диалог один — поэтому команда, а не три копии.
 *
 * `bookId` — книга, чью обложку правят. Карточка закрытой книги в «Проектах»
 * передаёт свой id: диалог читает эту книгу сам и **не** переключает открытую.
 */
interface OpenCoverCommand {
  type: 'open-cover';
  bookId?: string;
}

/**
 * «Переписать по замечаниям» из секции «Стиль главы»: ревизия запускается в
 * рабочей зоне (`WritingWorkspace`), где живёт агент, а кнопка — в правой панели.
 */
interface RewriteByStyleNotesCommand {
  type: 'rewrite-by-style-notes';
}

/**
 * Открыть `FinaleDialog` из панели «Контекст»: сам диалог живёт в
 * `WritingWorkspace`, а карточка «Арки и финал» рендерится в правой панели
 * (`Index.tsx`), поэтому запрос идёт через шину команд.
 */
interface OpenFinaleCommand {
  type: 'open-finale';
  step: 'mode' | 'audit';
}

/**
 * Секции «Настроек», к которым можно подвести пользователя. Совпадают с
 * `data-testid` блоков страницы (`settings-<section>`), поэтому адрес команды и
 * адрес прокрутки — одно и то же.
 */
export type SettingsSection =
  | 'interface'
  | 'service'
  | 'storage'
  | 'advanced'
  | 'errors'
  | 'about';

/**
 * Открыть раздел «Настройки» (интерфейс, журнал ошибок, сервисные входы).
 * Ведёт туда же, куда вкладка шапки: аудит промпта и диагностика не должны
 * знать о раскладке страницы. `section` — необязательный адрес внутри раздела.
 *
 * `entry` — id записи реестра (`data/settingsRegistry.ts`). По нему страница
 * открывает нужный раздел, прокручивает к карточке и подсвечивает её: палитра
 * команд и поиск по настройкам отвечают одинаково — «где это лежит».
 */
interface OpenSettingsCommand {
  type: 'open-settings';
  section?: SettingsSection;
  entry?: string;
}

/**
 * Открыть мастер создания книги. Сам мастер живёт в `ProjectManager` (вкладка
 * «Книги»), поэтому команда сначала переключает раздел, а страница передаёт
 * сигнал открытия в список книг — очередь шины доставляет команду до подписки
 * только первому подписчику, и «создать книгу» с другой вкладки иначе терялось.
 */
interface OpenNewBookCommand {
  type: 'open-new-book';
}

/**
 * Открыть очередь проб режима отладки. Входов несколько (тост «Открыть»,
 * кнопка в карточке настроек, чипс полосы прогона), а диалог один — поэтому
 * команда, а не три экземпляра модала. Сама очередь — сессия
 * (`stores/useDebugProbesStore`), диалог лишь её показывает.
 */
interface OpenDebugProbesCommand {
  type: 'open-debug-probes';
}

export type AppCommand =
  | RunAgentCommand
  | SwitchChapterCommand
  | OpenAgentTabCommand
  | OpenTransferCommand
  | OpenBookImportCommand
  | OpenContinueBookCommand
  | OpenFinaleCommand
  | OpenChapterHistoryCommand
  | OpenChapterMetaChatCommand
  | SaveChapterNowCommand
  | OpenLibraryImportCommand
  | OpenApiSettingsCommand
  | OpenApiStatsCommand
  | OpenLocalModelsCommand
  | OpenVolumeSettingsCommand
  | OpenAnalyticsCommand
  | OpenBookIssuesCommand
  | OpenBibleCommand
  | OpenWorkspaceCommand
  | OpenStyleSelectorCommand
  | OpenStyleRulesCommand
  | FocusStyleQuoteCommand
  | FocusIllustrationCommand
  | OpenCoverCommand
  | RewriteByStyleNotesCommand
  | OpenSettingsCommand
  | OpenNewBookCommand
  | OpenDebugProbesCommand;

/**
 * Реестр видов команд.
 *
 * `satisfies Record<AppCommand['type'], true>` — компиляторный страж: новый тип
 * команды без записи здесь не соберётся. Runtime-страж (`commandBus.test.ts`)
 * дополнительно требует, чтобы каждая команда была обработана в UI-слое,
 * поэтому «добавил команду, но забыл обработчик» ловится тестом, а не ревью.
 */
export const COMMAND_KINDS = {
  'run-agent': true,
  'switch-chapter': true,
  'open-agent-tab': true,
  'open-transfer': true,
  'open-book-import': true,
  'open-continue-book': true,
  'open-finale': true,
  'open-library-import': true,
  'open-api-settings': true,
  'open-api-stats': true,
  'open-local-models': true,
  'open-volume-settings': true,
  'open-chapter-history': true,
  'open-chapter-meta-chat': true,
  'save-chapter-now': true,
  'open-analytics': true,
  'open-book-issues': true,
  'open-bible': true,
  'open-workspace': true,
  'open-style-selector': true,
  'open-style-rules': true,
  'focus-style-quote': true,
  'focus-illustration': true,
  'open-cover': true,
  'rewrite-by-style-notes': true,
  'open-settings': true,
  'open-new-book': true,
  'open-debug-probes': true,
} satisfies Record<AppCommand['type'], true>;

type CommandHandler = (command: AppCommand) => void;

const listeners = new Set<CommandHandler>();
let pending: AppCommand[] = [];

/** Отправить команду: подписчикам сразу, иначе — в очередь ожидания. */
export function emitAppCommand(command: AppCommand): void {
  if (listeners.size === 0) {
    pending.push(command);
    return;
  }
  for (const listener of [...listeners]) listener(command);
}

/** Подписаться на команды; накопленная очередь доставляется сразу при подписке. */
export function subscribeAppCommands(handler: CommandHandler): () => void {
  listeners.add(handler);

  if (pending.length > 0) {
    const queued = pending;
    pending = [];
    for (const command of queued) handler(command);
  }

  return () => {
    listeners.delete(handler);
  };
}
