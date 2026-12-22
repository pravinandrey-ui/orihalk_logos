/**
 * Реестр настроек — единственный источник навигатора, поиска и палитры команд.
 *
 * Почему реестр, а не ручная разметка страницы: настройки живут в четырёх местах
 * (страница, диалог ключей, вкладка «Детали», книжные настройки), и добавленный
 * блок легко забыть в поиске. Здесь блок без записи просто не отрисуется —
 * забыть нельзя.
 *
 * Запись знает **куда вести**: якорь внутри страницы (`data-testid`) или команда
 * шины (вход в «Детали», диалог). Компоненты не переносятся — меняются только
 * точки входа.
 */
import type { AppCommand, SettingsSection } from '../utils/commandBus';

/** Раскладка страницы: разделы навигатора в порядке чтения. */
interface SettingsSectionMeta {
  id: SettingsSection;
  title: string;
  /** Одна строка под заголовком раздела: что здесь вообще водится. */
  hint: string;
}

export const SETTINGS_SECTIONS: SettingsSectionMeta[] = [
  {
    id: 'interface',
    title: 'Вид и чтение',
    hint: 'Режим отображения, тема, шрифт рукописи, редактор, уведомления и счётчики объёма',
  },
  {
    id: 'service',
    title: 'Подключение ИИ',
    hint: 'Необязательно: ключи API, расход ИИ и помощники',
  },
  {
    id: 'storage',
    title: 'Сохранение и копии',
    hint: 'Резервные копии рукописи и всего рабочего пространства',
  },
  {
    id: 'advanced',
    title: 'Для опытных',
    hint: 'Тонкие настройки: помощники, порядок работы, шаблоны и библиотека',
  },
  { id: 'errors', title: 'Журнал ошибок', hint: 'Что пошло не так за время работы и что с этим делать' },
  { id: 'about', title: 'О приложении', hint: 'Версия, состояние сборки и история обновлений' },
];

type SettingsRoute =
  | { kind: 'anchor'; anchor: string }
  | { kind: 'command'; command: AppCommand };

export interface SettingsEntry {
  /** Стабильный id: по нему строится якорь и находится карточка. */
  id: string;
  title: string;
  /** Одна строка живым языком — то, что видно в результатах поиска. */
  description: string;
  keywords: string[];
  section: SettingsSection;
  route: SettingsRoute;
}

/** Якорь карточки внутри страницы: `settings-card-<id>`. */
export function settingsAnchor(entryId: string): string {
  return `settings-card-${entryId}`;
}

/**
 * Записи реестра. Порядок — порядок карточек в разделе: навигатор и поиск
 * читают его же, поэтому «найти» и «увидеть глазами» всегда совпадают.
 */
export const SETTINGS_ENTRIES: SettingsEntry[] = [
  {
    id: 'complexity',
    title: 'Режим отображения',
    description: 'Лёгкий, Стандартный или Расширенный: какие разделы и настройки видны',
    keywords: [
      'сложность',
      'режим',
      'отображения',
      'лёгкий',
      'легкий',
      'стандартный',
      'расширенный',
      'интерфейс',
      'скрыть',
      'показать',
    ],
    section: 'interface',
    route: { kind: 'anchor', anchor: settingsAnchor('complexity') },
  },
  {
    id: 'appearance',
    title: 'Вид и чтение',
    description: 'Темы, масштаб всего интерфейса и плотность',
    keywords: ['тема', 'тёмная', 'светлая', 'глубина', 'интерфейс', 'плотность', 'компактная', 'полная', 'внешний вид', 'контраст'],
    section: 'interface',
    route: { kind: 'anchor', anchor: settingsAnchor('appearance') },
  },
  {
    id: 'editor',
    title: 'Редактор главы',
    description: 'Шрифт и размер рукописи, межстрочный интервал, режим текста, выравнивание, строка объёма, панель форматирования',
    keywords: ['редактор', 'wysiwyg', 'разметка', 'стили', 'выравнивание', 'объём', 'форматирование', 'шрифт', 'шрифты', 'гарнитура', 'кегль', 'размер текста', 'интервал', 'литерата', 'georgia', 'inter'],
    section: 'interface',
    route: { kind: 'anchor', anchor: settingsAnchor('editor') },
  },
  {
    id: 'chats',
    title: 'Внешние чаты',
    description: 'Открывать в панели приложения или в системном браузере',
    keywords: ['чат', 'чаты', 'браузер', 'qwen', 'deepseek', 'kimi', 'панель', 'внешний'],
    section: 'interface',
    route: { kind: 'anchor', anchor: settingsAnchor('chats') },
  },
  {
    id: 'chat-browser',
    title: 'Браузер чатов',
    description: 'Как открывается внешний чат: представление браузера, язык, часовой пояс и входы',
    keywords: ['браузер', 'чат', 'user-agent', 'отпечаток', 'окружение', 'cookies', 'вход', 'авторизация'],
    section: 'interface',
    route: { kind: 'anchor', anchor: settingsAnchor('chat-browser') },
  },
  {
    id: 'notify',
    title: 'Уведомления о проблемах',
    description: 'Когда показывать значки проблем книги и присылать напоминания',
    keywords: ['уведомления', 'проблемы', 'напоминания', 'значки'],
    section: 'interface',
    route: { kind: 'anchor', anchor: settingsAnchor('notify') },
  },
  {
    id: 'volume',
    title: 'Счётчики объёма',
    description: 'Считать слова, знаки или и то и другое, объём главы',
    keywords: ['объём', 'слова', 'знаки', 'счётчик', 'глава', 'размер'],
    section: 'interface',
    route: { kind: 'anchor', anchor: settingsAnchor('volume') },
  },
  {
    id: 'sync',
    title: 'Синхронизация через папку',
    description: 'Обмен книгами между устройствами через папку, выбор состава и конфликты',
    keywords: ['синхронизация', 'папка', 'webdav', 'устройства', 'конфликт', 'обмен'],
    section: 'storage',
    route: { kind: 'anchor', anchor: settingsAnchor('sync') },
  },
  {
    id: 'api-keys',
    title: 'Ключи и модели API',
    description: 'Провайдер, ключ, модель, таймаут и проверка связи',
    keywords: ['ключ', 'ключи', 'api', 'провайдер', 'модель', 'таймаут', 'токен', 'связь'],
    section: 'service',
    route: { kind: 'command', command: { type: 'open-api-settings' } },
  },
  {
    id: 'api-stats',
    title: 'Расход ИИ',
    // Деньги вышли из статистики релизом 0.5.13: обещать «стоимость» нельзя.
    description: 'Запросы, токены и экономия по помощникам и моделям',
    keywords: ['статистика', 'токены', 'запросы', 'экономия', 'замеры', 'диагностика'],
    section: 'service',
    // Свой диалог, а не карточка ключей: поиск открывает то, что обещает подпись.
    route: { kind: 'command', command: { type: 'open-api-stats' } },
  },
  {
    id: 'image-provider',
    title: 'Генератор изображений',
    description: 'Локальный FLUX, OpenAI Images или свой OpenAI-совместимый сервер',
    keywords: ['изображения', 'картинки', 'иллюстрации', 'flux', 'openai images', 'провайдер', 'ключ', 'модель'],
    section: 'service',
    route: { kind: 'anchor', anchor: settingsAnchor('image-provider') },
  },
  {
    id: 'local-models',
    title: 'Локальные модели',
    description: 'Свой сервер на устройстве: адрес, список моделей и тест-чат',
    keywords: [
      'локальные',
      'локальная модель',
      'локальный сервер',
      'ollama',
      'lm studio',
      'llama.cpp',
      'localhost',
      'cors',
      'чат',
      'тест',
      'скорость',
    ],
    section: 'service',
    // Своя нативная панель, а не карточка ключей: поиск открывает то, что
    // обещает подпись, и не подменяет диалог API.
    route: { kind: 'command', command: { type: 'open-local-models' } },
  },
  {
    id: 'model-debug',
    title: 'Отладка моделей',
    description: 'Сравнить модель на реальных данных: результат ждёт решения в пробах',
    keywords: ['отладка', 'проба', 'локальная модель', 'сравнение', 'было стало', 'эксперимент'],
    section: 'service',
    route: { kind: 'anchor', anchor: 'settings-card-model-debug' },
  },
  {
    id: 'transfer',
    title: 'Загрузка и сохранение',
    description: 'Полная копия пространства, импорт книги из файла, перенос',
    keywords: ['импорт', 'экспорт', 'перенос', 'бэкап', 'копия', 'резервная', 'архив'],
    section: 'storage',
    route: { kind: 'command', command: { type: 'open-transfer', tab: 'export' } },
  },
  {
    id: 'mirror',
    title: 'Зеркало рукописи',
    description: 'Автоматическая копия книги в выбранную папку на диске',
    keywords: ['зеркало', 'папка', 'диск', 'файл', 'синхронизация', 'копия', 'резервная'],
    section: 'storage',
    route: { kind: 'anchor', anchor: settingsAnchor('mirror') },
  },
  {
    id: 'workspace-copy',
    title: 'Копия рабочего пространства',
    description: 'Ежедневная резервная копия рабочих пространств и восстановление из неё',
    keywords: ['копия', 'бэкап', 'резервная', 'пространство', 'папка', 'восстановление'],
    section: 'storage',
    route: { kind: 'anchor', anchor: settingsAnchor('workspace-copy') },
  },
  {
    // Заголовок совпадает с именем под-вкладки: поиск настроек не должен
    // придумывать разделу третье имя (страж — `detailsTabs.test.ts`).
    id: 'agents',
    title: 'Помощники',
    description: 'Кто что делает: план, текст, критика, редактура и Библия',
    keywords: ['помощники', 'агенты', 'промпты', 'роли', 'системные', 'адаптация'],
    section: 'advanced',
    route: { kind: 'command', command: { type: 'open-agent-tab', tab: 'agents' } },
  },
  {
    id: 'pipelines',
    title: 'Сценарии работы',
    description: 'Порядок этапов работы над книгой, каналы запуска и проверка настроек',
    keywords: ['пайплайн', 'пресет', 'этапы', 'контур', 'порядок', 'я пишу сам', 'авторский', 'внешний чат', 'проверка рукописи'],
    section: 'advanced',
    route: { kind: 'command', command: { type: 'open-agent-tab', tab: 'pipelines' } },
  },
  {
    // Настройка переехала в «Пайплайны», но понятие из поиска не исчезает:
    // запись ведёт туда же, где теперь живёт сегмент канала.
    id: 'default-channel',
    title: 'Канал по умолчанию',
    description: 'Что запускается через API, а что — во внешнем чате',
    keywords: ['канал', 'api', 'внешний чат', 'провайдер', 'по умолчанию', 'служебные агенты'],
    section: 'advanced',
    route: { kind: 'command', command: { type: 'open-agent-tab', tab: 'pipelines' } },
  },
  {
    // Имя под-вкладки, а не третье название раздела: «Внешние промпты» и
    // «Мастерская» у одного таба — три имени одного места.
    id: 'external',
    title: 'Промпт-мастерская',
    description: 'Шаблоны для внешних чатов, промпты идей, стиля и жанров, проверка разбора',
    keywords: ['внешние', 'промпты', 'чат', 'обёртка', 'подстановка', 'мастерская', 'шаблоны'],
    section: 'advanced',
    route: { kind: 'command', command: { type: 'open-agent-tab', tab: 'external' } },
  },
  {
    id: 'library',
    title: 'Библиотека',
    description: 'Манеры авторов, жанры и импорт произведений',
    keywords: [
      'библиотека',
      'каталог',
      'манеры',
      'пресеты манер',
      'жанры',
      'пресеты',
      'импорт',
      'оверлей',
    ],
    section: 'advanced',
    route: { kind: 'command', command: { type: 'open-agent-tab', tab: 'library' } },
  },
  {
    id: 'errors',
    title: 'Журнал ошибок',
    description: 'Что пошло не так за время работы и как это прочитать',
    keywords: ['ошибки', 'журнал', 'сбой', 'лог', 'диагностика'],
    section: 'errors',
    route: { kind: 'anchor', anchor: settingsAnchor('errors') },
  },
  {
    id: 'update',
    title: 'Обновления приложения',
    description: 'Проверка новой версии, автопроверка и установка на устройство',
    keywords: [
      'обновление',
      'обновления',
      'версия',
      'проверка',
      'updater',
      'релиз',
      'установка',
      'установить',
      'pwa',
      'десктоп',
      'установщик',
      'приложение',
    ],
    section: 'about',
    route: { kind: 'anchor', anchor: settingsAnchor('update') },
  },
  {
    id: 'about',
    title: 'О приложении',
    description: 'Версия, состояние сборки и история обновлений',
    keywords: ['версия', 'о приложении', 'релиз', 'обновление', 'сборка'],
    section: 'about',
    route: { kind: 'anchor', anchor: settingsAnchor('about') },
  },
];

/** Раздел — по id записи: используется навигацией из палитры. */
export function findSettingsEntry(id: string): SettingsEntry | undefined {
  return SETTINGS_ENTRIES.find(entry => entry.id === id);
}


/** Видимость разделов настроек по сложности интерфейса и подключению ИИ. */
export interface SettingsVisibility {
  complex: boolean;
  allowAiConfig: boolean;
  showAi: boolean;
  showExpert: boolean;
}

export function isSettingsSectionVisible(
  section: SettingsSection,
  visibility: Pick<SettingsVisibility, 'allowAiConfig' | 'showExpert'>
): boolean {
  if (section === 'service') return visibility.allowAiConfig;
  if (section === 'advanced' || section === 'errors' || section === 'about') {
    return visibility.showExpert;
  }
  return true;
}

const EXPERT_SERVICE_ENTRIES = new Set(['image-provider', 'local-models', 'model-debug']);
const EXPERT_INTERFACE_ENTRIES = new Set(['chats', 'chat-browser']);

export function isSettingsEntryVisible(
  entry: SettingsEntry,
  visibility: SettingsVisibility
): boolean {
  if (!isSettingsSectionVisible(entry.section, visibility)) return false;
  if (entry.section === 'interface' && EXPERT_INTERFACE_ENTRIES.has(entry.id)) {
    return visibility.showExpert && visibility.showAi;
  }
  if (entry.section === 'service') {
    if (entry.id === 'api-stats' || entry.id === 'stats') return visibility.showAi;
    if (EXPERT_SERVICE_ENTRIES.has(entry.id)) return visibility.showExpert;
  }
  return true;
}
