/**
 * Копия книги: новая идентичность, тот же текст.
 *
 * Функция чистая — только данные, без хранилища и тостов (запись и вложения
 * живут в `stores/bookCopyActions.ts`). Поэтому её поведение проверяет юнит-тест,
 * а не e2e.
 *
 * Что **копируется**: главы (включая журнал версий автора), Библия, словарь,
 * стиль, конфиг генерации, финал, пайплайн, набор промптов, обложка, бриф.
 * Копия — это вторая книга автора, а не «заготовка».
 *
 * Что **снимается** и почему:
 *  - `completedAt` — копия не завершена, иначе она сразу открывала бы
 *    «продолжение цикла» от чужого финала;
 *  - `wizardDraft` — копия делается из готовой книги; незавершённой настройки
 *    у неё нет, а пункта «Сделать копию» у черновика мастера и не существует;
 *  - `seriesId` и `continuedFrom` — провенанс тома: копия не второй том цикла, а
 *    та же книга рядом;
 *  - `summaries` — саммари произведения читает главы, и копия соберёт своё; чужая
 *    сводка при этом не врёт о тексте, которого в копии нет;
 *  - `dailyProgress` и `dailyHistory` — дневная бухгалтерия исходной книги: у
 *    копии своя жизнь и свой календарь.
 *
 * Название — `<Название> (копия)`: та же конвенция, что у `cloneBookAsCopy`
 * переноса рабочего пространства.
 */
import type { Book } from '../types/book';
import { stampBookSchema } from '../data/bookSchema';
import { generateId } from './ids';

/** Суффикс названия копии. */
export const BOOK_COPY_SUFFIX = ' (копия)';

/** Копия книги: новая запись с тем же содержимым и снятыми метками. */
export function buildBookCopy(source: Book): Book {
  const {
    completedAt: _completedAt,
    wizardDraft: _wizardDraft,
    seriesId: _seriesId,
    continuedFrom: _continuedFrom,
    summaries: _summaries,
    dailyProgress: _dailyProgress,
    dailyHistory: _dailyHistory,
    dailyChapterHistory: _dailyChapterHistory,
    ...rest
  } = source;
  void _dailyChapterHistory;
  const now = Date.now();

  return stampBookSchema({
    ...rest,
    // Счётчик версий описывает то, что реально лежит в копии: полную цепочку
    // поднимает вызывающий (`withBookHistories`) до копирования, а если она не
    // поднялась — лучше честно показать меньше версий, чем обещать потерянные.
    chapters: source.chapters.map(chapter =>
      chapter.historyCount === undefined
        ? chapter
        : { ...chapter, historyCount: chapter.contentHistory?.length ?? 0 }
    ),
    id: generateId(),
    title: `${source.title}${BOOK_COPY_SUFFIX}`,
    createdAt: now,
    updatedAt: now,
  });
}
