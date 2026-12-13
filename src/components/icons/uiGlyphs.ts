/**
 * Утилитарный слой реестра смыслов: действия и состояния интерфейса.
 *
 * Реестр фиксирует **смыслы**, а не глифы: `WARNING` — один на всё
 * «предупреждение», даже если раньше в коде жили два (`AlertTriangle` и
 * `AlertCircle` в роли предупреждения). Именно поэтому два глифа на одно
 * понятие становятся невозможными, а не «не рекомендованными».
 *
 * Два слоя — два файла: предметные смыслы (`semantics.ts`) растут вместе с
 * продуктом, утилитарные — вместе с интерфейсом, и `lint:icons` проверяет каждый
 * слой отдельно. Импорт один: `semantics.ts` реэкспортирует этот набор, а карта
 * `ICON_SENSES` склеивает оба слоя для стражей.
 *
 * Правило прежнее (`docs/DESIGN_SYSTEM.md` §4): `import … from 'lucide-react'`
 * вне файлов-владельцев реестра запрещён — страж `lint:icons`.
 */
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowDownUp,
  ArrowLeft,
  Ban,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Coins,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  History,
  Info,
  KeyRound,
  Loader2,
  MapPin,
  Maximize2,
  Minus,
  Minimize2,
  MoreHorizontal,
  PanelLeft,
  PanelRight,
  Pencil,
  Play,
  Plus,
  Quote,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Save,
  ScrollText,
  Search,
  Send,
  Server,
  Square,
  Stethoscope,
  Zap,
  MessageSquare,
  type LucideIcon,
} from 'lucide-react';

/** Добавить, создать. */
export const ADD = Plus;
/** Подтвердить, принять. */
export const CONFIRM = Check;
/** Запрос идёт: спиннер. */
export const BUSY = Loader2;
/** Ещё действия строки (меню «…»). */
export const MORE = MoreHorizontal;
/** Поиск и фильтр. */
export const SEARCH = Search;
/** Свернуть: поворот задаёт состояние, а не смысл. */
export const COLLAPSE = ChevronDown;
/** Развернуть. */
export const EXPAND = ChevronUp;
/** Пояснение, а не предупреждение. */
export const INFO = Info;
/** Предупреждение: что-то требует решения автора. */
export const WARNING = AlertTriangle;
/** Ошибка: действие не выполнилось. */
export const ERROR = AlertCircle;
/** Успех: действие выполнено. */
export const SUCCESS = CheckCircle2;
/**
 * Чего в манере избегать (антипаттерны).
 *
 * Отдельный смысл, а не `BAD`: «плохой пример» — оценка образца, а здесь —
 * запрет, который уйдёт в промпт. Запрет читается знаком «перечёркнуто», и
 * путать его с «не понравилось» нельзя.
 */
export const AVOID = Ban;
/** Повторить неудавшееся действие. */
export const RETRY = RefreshCw;
/** Обновить данные с источника. */
export const REFRESH = RotateCw;
/** Отменить / вернуть как было. */
export const UNDO = RotateCcw;
/** Переход во внешний сервис. */
export const EXTERNAL = ExternalLink;
/** Скачать файл. */
export const DOWNLOAD = Download;
/** Записать на диск. */
export const SAVE = Save;
/** Запустить прогон. */
export const PLAY = Play;
/** Остановить прогон. */
export const STOP = Square;
/** Убрать, сжать (не «удалить»). */
export const MINUS = Minus;
/** Отправить сообщение или запрос. */
export const SEND = Send;
/** Локальный сервер. */
export const SERVER = Server;
/** Диагностика: проверка здоровья соединения. */
export const DIAGNOSE = Stethoscope;
/** Цитата. */
export const QUOTE = Quote;
/** Время, длительность. */
export const CLOCK = Clock;
/** Ключ API. */
export const KEY = KeyRound;
/** Токены и расход. */
export const ENERGY = Zap;
/** Модель и локальный расчёт. */
export const CPU = Cpu;
/** Ручная правка. */
export const PENCIL = Pencil;
/** Сообщение/реплика. */
export const MESSAGE = MessageSquare;
/** Шаг назад. */
export const ARROW_LEFT = ArrowLeft;
/** Шаг вперёд. */
export const ARROW_RIGHT = ArrowRight;
/** Перенос в другое место. */
export const ARROW_UP_RIGHT = ArrowUpRight;
/** Локация, место действия. */
export const LOCATION = MapPin;
/** Активность: процесс идёт. */
export const ACTIVITY = Activity;
/** История версий. */
export const HISTORY = History;
/** Вход в левую панель (лист на узком экране). */
export const PANEL_LEFT = PanelLeft;
/** Вход в правую панель (лист на узком экране). */
export const PANEL_RIGHT = PanelRight;
/** Развернуть на весь экран (режим фокусировки). */
export const ZOOM_IN = Maximize2;
/** Выйти из полноэкранного режима. */
export const ZOOM_OUT = Minimize2;
/** Обмен: импорт и экспорт одним действием. */
export const TRANSFER = ArrowDownUp;
/**
 * Копия: новая запись с тем же содержимым.
 *
 * Не `SAVE` и не `ADD`: копия — не «записать» и не «создать с нуля», а «взять
 * то же самое второй раз». Пункт «Сделать копию» карточки книги берёт глиф
 * отсюда.
 */
export const COPY = Copy;
/** Стоимость: токены в деньгах. */
export const COST = Coins;
/** Журнал вызовов и событий. */
export const LOG = ScrollText;

/** Утилитарный слой картой — для стража `lint:icons` и тестов реестра. */
export const UI_GLYPHS: Record<string, LucideIcon> = {
  ADD,
  CONFIRM,
  BUSY,
  MORE,
  SEARCH,
  COLLAPSE,
  EXPAND,
  INFO,
  WARNING,
  ERROR,
  SUCCESS,
  AVOID,
  RETRY,
  REFRESH,
  UNDO,
  EXTERNAL,
  DOWNLOAD,
  SAVE,
  PLAY,
  STOP,
  SEND,
  SERVER,
  DIAGNOSE,
  MINUS,
  QUOTE,
  CLOCK,
  KEY,
  ENERGY,
  CPU,
  PENCIL,
  MESSAGE,
  ARROW_LEFT,
  ARROW_RIGHT,
  ARROW_UP_RIGHT,
  LOCATION,
  ACTIVITY,
  HISTORY,
  PANEL_LEFT,
  PANEL_RIGHT,
  ZOOM_IN,
  ZOOM_OUT,
  TRANSFER,
  COPY,
  COST,
  LOG,
};
