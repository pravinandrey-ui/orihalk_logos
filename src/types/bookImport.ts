/**
 * Контракт импорта сторонней книги (файл → главы → анализ → книга).
 *
 * Здесь только данные: парсер (`utils/manuscriptImport`), пайплайн анализа
 * (`utils/bookImport`) и мастер (`components/transfer/bookImport`) обмениваются
 * этими формами. Ничего из этого не попадает в книгу целиком: в `Book` уезжает
 * лишь `importSource` (провенанс) и уже созданные главы с Библией.
 */
import type {
  BookForm,
  BookKind,
  BookGenerationConfig,
  BookStyleConfig,
  TargetAudience,
} from './book';
import type { ExtractedEntityDiff } from './agent';
import type { PromptSetId } from '../agents/prompts/sets/types';

/** Формат исходного файла сторонней книги. */
export type SourceFormat =
  | 'markdown'
  | 'txt'
  | 'html'
  | 'fb2'
  | 'epub'
  | 'docx'
  | 'doc'
  | 'odt'
  | 'pdf';

/** Глубина анализа: быстрый (главы с усечением) или полный (полный текст пачками). */
export type ImportAnalysisMode = 'fast' | 'full';

/**
 * Канал анализа:
 *  - `api` — провайдер модели (sequential, отменяемо);
 *  - `external` — ручной внешний чат (копировать промпт → вставить ответ);
 *  - `heuristic` — оффлайн-эвристика, работает без ключа и без сети.
 */
export type ImportChannel = 'api' | 'external' | 'heuristic';

/** Состояние прогона анализа в черновике мастера. */
export type ImportStatus = 'idle' | 'running' | 'paused' | 'error';

/** Шаг мастера. */
export type BookImportStep = 'file' | 'chapters' | 'style' | 'analysis' | 'review' | 'done';

/**
 * Провенанс импортированной книги. Живёт в документе книги (как провенанс
 * прогона главы), поэтому не требует нового ключа хранения и не расходится с
 * бэкапом.
 */
export interface ImportSource {
  format: SourceFormat;
  fileName: string;
  bytes: number;
  importedAt: number;
  mode: ImportAnalysisMode;
  channel: ImportChannel;
  /** Сколько глав реально прошло через анализ (могло быть меньше всех). */
  chaptersAnalyzed: number;
  /** Сколько глав было в рукописи на момент импорта: граница «загруженное». */
  chapterCount?: number;
  /** Модель, которой разбирали (провайдер + имя), если канал был `api`. */
  model?: string;
  /**
   * Откуда взялась манера продолжения: `heuristic` — посчитана по тексту книги
   * без ИИ, `model` — уточнена профилировщиком, `none` — манера не задавалась.
   */
  styleSource?: 'model' | 'heuristic' | 'none';
  /**
   * Сколько замечаний нашёл аналитик. Провенанс честно показывает, что импорт
   * текст **не правил**: замечания предлагаются автору, применяет он сам.
   */
  issuesCount?: number;
}

/** Саммари одной главы из ответа аналитика. */
export interface ImportChapterSummary {
  number: number;
  summary: string;
}

/** Пачка запросов: сколько глав уходит в один вызов и сколько знаков в промпте. */
export interface ImportWindow {
  index: number;
  /** Номера глав книги (1-based) в этой пачке. */
  chapterNumbers: number[];
  /** Оценка объёма текста пачки (знаки) — для стоимости и прогресса. */
  chars: number;
}

/** Дифф сущностей конкретной пачки: номер главы нужен для провенанса Библии. */
export interface ImportEntityDiff {
  chapterNumber: number;
  diff: ExtractedEntityDiff;
}

/**
 * Тип замечания аналитика к загруженному тексту.
 *
 * Это не этап ревизии: импорт ничего не правит. Замечание — предложение автору,
 * с цитатой из текста и готовой правкой, которую он копирует сам.
 */
export type ImportIssueSeverity = 'logic' | 'continuity' | 'fact' | 'style';

/**
 * Решение автора по замечанию аналитика.
 *
 * `book` — замечание станет заметкой главы (поведение по умолчанию: отчёт
 * аналитика не теряется молча), `ignored` — остаётся в разборе, но в книгу не
 * едет. Решение — часть черновика (`utils/bookImport/draft.ts`), а не книги:
 * книга получает уже отфильтрованный результат.
 */
export type ImportIssueDecision = 'book' | 'ignored';

/** Замечание к тексту главы с предлагаемой правкой. */
export interface ImportIssue {
  /** Номер главы книги (1-based). */
  chapterNumber: number;
  severity: ImportIssueSeverity;
  /** Что не так — короткая формулировка. */
  issue: string;
  /** Точная цитата из текста, на которой видно проблему. */
  quote: string;
  /** Предлагаемая правка: что именно изменить. */
  suggestion: string;
}

/** Результат разобранной пачки. */
export interface ImportWindowResult {
  index: number;
  chapterNumbers: number[];
  summaries: ImportChapterSummary[];
  diff: ExtractedEntityDiff;
  /** Пачку пропустили после ошибки: сделанное не обнуляется. */
  skipped?: boolean;
  /** Замечания по главам этой пачки (пустой список — валидный результат). */
  issues?: ImportIssue[];
  /** Ожидаемые главы, которых в ответе не было: приняли, но честно сказали. */
  missingChapters?: number[];
}

/** Метаданные книги, полученные анализом (или эвристикой). */
export interface ImportedBookMeta {
  title: string;
  genre: string;
  synopsis: string;
  kind?: BookKind;
  form?: BookForm;
  targetAudience?: TargetAudience;
}

/** Глава, готовая к записи в книгу. */
export interface ImportedBookChapter {
  title: string;
  text: string;
  summary?: string;
}

/**
 * Полная нагрузка единственной мутации записи (`useBookStore.applyImportedBook`).
 * Библия приходит диффами и сливается существующим `mergeEntities` — одна
 * модель канона на всё приложение.
 *
 * Стиль, объём и набор промптов едут здесь же: иначе продолжение импортированной
 * книги писалось бы «типичным представителем жанра», а цель по числу глав
 * оставалась бы дефолтной. Поля необязательные — импорт без шага «Стиль»
 * работает как раньше.
 */
export interface ImportedBookPayload {
  meta: ImportedBookMeta;
  chapters: ImportedBookChapter[];
  diffs: ImportEntityDiff[];
  /**
   * Замечания аналитика. При записи книги они становятся **заметками глав**
   * (`Chapter.styleFeedback.notes` с `origin: 'import'`) — нового поля в книге
   * не появляется: замечание живёт тем же путём, что заметка автора, и уходит
   * тем же блоком промпта.
   */
  issues?: ImportIssue[];
  importSource: ImportSource;
  styleConfig?: BookStyleConfig;
  generationConfig?: BookGenerationConfig;
  promptSetId?: PromptSetId;
}

/** Итог записи: id книги и человекочитаемая сводка для шага «Готово». */
export interface ImportedBookResult {
  bookId: string;
  summary: string;
}
