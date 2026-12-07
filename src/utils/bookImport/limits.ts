/**
 * Лимиты и ошибки импорта сторонней книги.
 *
 * Файл книги — недоверенный ввод, поэтому все «сколько можно» живут в одном
 * месте: парсер, планировщик пачек и мастер читают одни числа, а не
 * договорённости в комментариях. Ошибка импорта несёт код и готовый русский
 * текст (`data/errorMessages.ts`), чтобы UI показывал его инлайном, а журнал —
 * код.
 */
import {
  BOOK_IMPORT_MESSAGES,
  type BookImportErrorCode,
} from '../../data/errorMessages';

export const BOOK_IMPORT_LIMITS = {
  /** Размер файла: больше — не читаем даже в память. */
  maxFileBytes: 8 * 1024 * 1024,
  /** Знаков в тексте после декодирования. */
  maxTextChars: 4_000_000,
  /** Глав в книге. */
  maxChapters: 500,
  /** Пачек запросов в полном режиме. */
  maxWindows: 60,
  /** Пачек в быстром режиме (главы с усечением). */
  fastMaxWindows: 6,
  /** Крошечные разделы приклеиваются к соседней главе. */
  minChapterChars: 200,
  /** Слишком длинная глава режется по абзацам. */
  maxChapterChars: 60_000,
  /** Куда режем, если заголовков нет вовсе. */
  chunkChars: 12_000,
  /** Бюджет знаков одной пачки в полном режиме. */
  fullWindowChars: 18_000,
  /** Усечение главы в быстром режиме: начало и финал. */
  fastChapterHeadChars: 1_200,
  fastChapterTailChars: 600,
} as const;

/**
 * Человеческая подпись лимита знаков: 4 000 000 → «4 млн», 250 000 → «250 тыс.».
 *
 * Технический лимит остаётся числом в `BOOK_IMPORT_LIMITS`; наружу показываем
 * читаемую величину, иначе в подписи появляется «до 4 000 тыс. знаков».
 */
export function formatCharLimit(chars: number): string {
  if (chars >= 1_000_000) {
    const millions = Math.round((chars / 1_000_000) * 10) / 10;
    return `${String(millions).replace('.', ',')} млн`;
  }
  if (chars >= 10_000) {
    return `${Math.round(chars / 1_000)} тыс.`;
  }
  return String(chars);
}

/** Ошибка импорта с кодом: UI различает причины без разбора текста. */
export class BookImportError extends Error {
  readonly code: BookImportErrorCode;

  constructor(code: BookImportErrorCode, detail?: string) {
    super(detail ? `${BOOK_IMPORT_MESSAGES[code]} ${detail}` : BOOK_IMPORT_MESSAGES[code]);
    this.name = 'BookImportError';
    this.code = code;
  }
}

/** Проверка размера файла до чтения содержимого. */
export function assertFileSize(bytes: number): void {
  if (bytes > BOOK_IMPORT_LIMITS.maxFileBytes) throw new BookImportError('too-large-file');
  if (bytes === 0) throw new BookImportError('empty-document');
}

/** Проверка объёма текста после декодирования. */
export function assertTextSize(chars: number): void {
  if (chars > BOOK_IMPORT_LIMITS.maxTextChars) throw new BookImportError('too-large-text');
  if (chars === 0) throw new BookImportError('no-text');
}
