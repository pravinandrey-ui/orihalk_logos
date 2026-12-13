/**
 * Формы парсера рукописи: файл → главы. Модуль чистый (без React и сторов),
 * поэтому его можно тестировать на строках и переиспользовать в любом канале.
 *
 * Модель разметки — одна: текст книги абзацами (`paragraphs`) и границы глав
 * (`marks`). Главы (`chapters`) — производное: и список шага «Главы», и текстовый
 * редактор разметки правят марки, поэтому второй способ менять границы
 * (массив глав) не нужен.
 */
import type { SourceFormat } from '../../types/bookImport';

export interface ParsedChapter {
  title: string;
  text: string;
}

/** Абзац рукописи. `heading` — строка признана заголовком, а не текстом. */
export interface MarkupParagraph {
  text: string;
  heading: boolean;
}

/**
 * Граница главы: индекс абзаца, с которого глава начинается.
 *
 * `heading` — граница стоит на строке-заголовке: эта строка становится
 * названием главы и не дублируется в её тексте. Марка, поставленная рукой в
 * текстовом режиме, всегда `heading: false`: абзац остаётся в тексте главы.
 *
 * `head` — «книга начинается с этого абзаца». Ставится у первой марки, если
 * автор решил, что титул и оглавление главой не являются: абзацы выше остаются
 * в разметке (их можно вернуть), но ни в одну главу не входят.
 */
export interface ChapterMark {
  paragraph: number;
  title: string;
  heading: boolean;
  head?: boolean;
}

export interface ManuscriptMarkup {
  paragraphs: MarkupParagraph[];
  marks: ChapterMark[];
}

/**
 * Код предупреждения парсера. Код — для логики и тестов, `message` — для
 * человека: UI показывает тексты как есть, не собирая их из кода.
 */
type ParseWarningCode =
  | 'no-headings'
  | 'merged-empty'
  | 'split-long'
  | 'many-chapters'
  | 'chapters-capped'
  | 'front-matter'
  | 'encoding-suspect'
  | 'unclosed-markup'
  | 'unsupported-content'
  | 'empty-document';

export interface ParseWarning {
  code: ParseWarningCode;
  message: string;
}

/** Подсказки из метаданных файла (FB2 `title-info`, EPUB OPF, `<h1>`/`<title>`). */
export interface ParseHints {
  title?: string;
  author?: string;
  genre?: string;
  annotation?: string;
}

export interface ParsedManuscript {
  format: SourceFormat;
  fileName: string;
  suggestedTitle: string;
  suggestedAuthor?: string;
  /** Жанровая гипотеза из метаданных файла (канонизируется в пайплайне). */
  suggestedGenre?: string;
  chapters: ParsedChapter[];
  /** Единственный источник границ: абзацы + марки (главы — производное). */
  markup: ManuscriptMarkup;
  warnings: ParseWarning[];
  bytes: number;
  chars: number;
}

/** Опции единого разбиения на главы. */
export interface SplitOptions {
  format: SourceFormat;
  /**
   * Строгий режим: короткие строки не считаются заголовками никогда.
   * Используется кнопкой «Пересобрать только по явным заголовкам».
   */
  strict?: boolean;
  /** Название первой главы, если у неё нет заголовка (например, `<title>`). */
  fallbackFirstTitle?: string;
}

/** Собрать предупреждение с готовым русским текстом. */
export function warning(code: ParseWarningCode, message: string): ParseWarning {
  return { code, message };
}
