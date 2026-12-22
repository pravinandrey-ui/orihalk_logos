/**
 * Реестр смыслов иконок: смысл → один глиф.
 *
 * Три правила (docs/DESIGN_SYSTEM.md §4):
 *  1. Один смысл — один глиф. Если два места рисуют одно и то же, они берут
 *     значение отсюда, а не `import` из `lucide-react` по месту.
 *  2. Глиф не дублирует подпись: рядом с названием разделы/этапа иконка — знак,
 *     а не второй текст; бейдж «Адаптирован под книгу» остаётся без иконки.
 *  3. В блоке — не более одного глифа одной семьи: `Sparkles` значит
 *     «сгенерировать», `Wand2` — «переписать по правилам»; «разобрать» — свой
 *     глиф (`REVISION`), а не ещё одна палочка с искрами.
 *
 * Страж `components/icons/__tests__/iconSemantics.test.ts` держит уникальность:
 * реестры вкладок, разделов правой области, этапов, служебных агентов и плиток
 * агентов (`agents-config/agentIcons.ts`) не делят глиф между разными смыслами.
 *
 * Реестр из двух слоёв: предметные смыслы здесь, утилитарные (добавить,
 * подтвердить, предупредить…) — в `uiGlyphs.ts`, отсюда они реэкспортируются.
 * Импорт один, а бюджет файла (`lint:size`) не упирается в потолок.
 */
import {
  Archive,
  BarChart3,
  BookMarked,
  CalendarDays,
  BookOpen,
  Bot,
  Braces,
  Compass,
  Feather,
  FilePenLine,
  FileSearch,
  FileText,
  Flag,
  Flame,
  FlaskConical,
  FolderKanban,
  GitBranch,
  GitFork,
  Globe,
  Heart,
  Image,
  Images,
  Layers,
  Lightbulb,
  ListTodo,
  MessagesSquare,
  NotebookPen,
  Palette,
  PenLine,
  PenTool,
  Settings2,
  Shield,
  ShieldCheck,
  Sparkles,
  Sprout,
  Star,
  Target,
  ThumbsDown,
  Trash2,
  Upload,
  Users,
  Wand2,
  Waypoints,
  X,
  SpellCheck2,
  type LucideIcon,
} from 'lucide-react';
import { UI_GLYPHS } from './uiGlyphs';

/** Сгенерировать новое (идея, черновик). */
export const AI_GENERATE = Sparkles;
/** Переписать по правилам (адаптация промптов, «магическая» правка). */
export const AI_ADAPT = Wand2;
/** Общение с бесплатным внешним чатом. */
export const EXTERNAL_CHAT = MessagesSquare;
/** Шаблон/обёртка промпта. */
export const PROMPT = Braces;
/** Порядок этапов главы. */
export const PIPELINE = GitBranch;
/** Ветка повествования (вариант главы). */
export const BRANCH = GitFork;
/** Структура произведения: главы, планы, архитектор. */
export const STRUCTURE = Compass;
/** Служебный агент как класс. */
export const SERVICE_AGENT = Bot;
/** План главы. */
export const PLAN = ListTodo;
/** Художественный текст. */
export const PROSE = PenTool;
/** Библия мира. */
export const WORLD = Globe;
/** Критика и разбор. */
export const CRITIQUE = Star;
/** Литературная правка/ревизия. */
export const REVISION = FilePenLine;
/** Связность канона: проверка непрерывности. */
export const CONTINUITY = Waypoints;
/** Читатели: бета-ридинг. */
export const READER = Users;
/** Финал книги и план завершения. */
export const FINALE = Flag;
/** Идеи. */
export const IDEAS = Lightbulb;
/** Стиль и жанры. */
export const STYLE = Palette;
/** Строгая JSON-схема этапа. */
export const STRICT_SCHEMA = Shield;
/** Аудит финала. */
export const FINALE_AUDIT = ShieldCheck;
/** Развёртывание брифа в структуру. */
export const SEED = Sprout;
/** Паспорт главы. */
export const CHAPTER_META = BookMarked;
/** Сжатие Библии. */
export const COMPACT = Archive;
/** Инструкция стиля из авторов. */
export const STYLE_INSTRUCTION = PenLine;
/** Проверка механики текста: орфография и пунктуация. */
export const PROOFREAD = SpellCheck2;
/** Саммари произведения. */
export const SUMMARY = FileText;
/** Обложка. */
export const COVER = Image;
/** Разбор пачек глав при импорте. */
export const IMPORT_ANALYSIS = FileSearch;
/** Импорт и загрузка. */
export const IMPORT = Upload;
/** Написание (вкладка рабочей зоны). */
export const WRITING = Feather;
/** Библиотека произведений. */
export const LIBRARY = FolderKanban;
/** Библия мира как вкладка. */
export const BIBLE = BookOpen;
/** Аналитика. */
export const ANALYTICS = BarChart3;
/** Детали: агенты, пайплайны, мастерская, библиотека. */
export const DETAILS = Layers;
/** Настройки. */
export const SETTINGS = Settings2;
/** Заметки и замечания к тексту (не путать с внешним чатом). */
export const NOTES = NotebookPen;
/** Пример, который сработал («Хорошо» в метках стиля). */
export const GOOD = Heart;
/** Пример, который не сработал («Плохо»). */
export const BAD = ThumbsDown;
/** Убрать запись насовсем. */
export const REMOVE = Trash2;
/** Закрыть поверхность (крестик). */
export const CLOSE = X;
/** Иллюстрации главы. */
export const ILLUSTRATION = Images;
/**
 * Отладка моделей: сравнение результата агента «было → стало».
 *
 * Глиф колбы, а не искры: «сгенерировать» уже занято (`AI_GENERATE`), а проба —
 * это опыт над моделью, а не ещё одна генерация. Тот же смысл несёт чипс
 * «Отладка · N» в полосе прогона.
 */
export const DEBUG = FlaskConical;

/** Календарь дней и целей (меню профиля, окно прогресса). */
export const CALENDAR = CalendarDays;
/** Цель книги и публикационный фрагмент. */
export const GOAL = Target;
/** Серия дней подряд с приростом. */
export const STREAK = Flame;

/** Тот же реестр картой — для стража уникальности. */
export const ICON_SEMANTICS: Record<string, LucideIcon> = {
  AI_GENERATE,
  AI_ADAPT,
  EXTERNAL_CHAT,
  PROMPT,
  PIPELINE,
  BRANCH,
  STRUCTURE,
  SERVICE_AGENT,
  PLAN,
  PROSE,
  WORLD,
  CRITIQUE,
  REVISION,
  CONTINUITY,
  READER,
  FINALE,
  IDEAS,
  STYLE,
  STRICT_SCHEMA,
  FINALE_AUDIT,
  SEED,
  CHAPTER_META,
  COMPACT,
  STYLE_INSTRUCTION,
  PROOFREAD,
  SUMMARY,
  COVER,
  IMPORT_ANALYSIS,
  IMPORT,
  WRITING,
  LIBRARY,
  BIBLE,
  ANALYTICS,
  DETAILS,
  SETTINGS,
  NOTES,
  GOOD,
  BAD,
  REMOVE,
  CLOSE,
  ILLUSTRATION,
  CALENDAR,
  GOAL,
  STREAK,
  DEBUG,
};

/**
 * Оба слоя одной картой: предметные смыслы плюс утилитарные.
 *
 * Нужна стражам (`scripts/check-icons.mjs`, `iconSemantics.test.ts`) и никому
 * больше: в разметке берут конкретную константу, а не карту.
 */
export const ICON_SENSES: Record<string, LucideIcon> = {
  ...ICON_SEMANTICS,
  ...UI_GLYPHS,
};

/**
 * Утилитарный слой (действия и состояния интерфейса) реэкспортируется отсюда,
 * чтобы импорт оставался один: `import { PLAN, CLOSE } from '../../icons/semantics'`.
 */
export * from './uiGlyphs';
