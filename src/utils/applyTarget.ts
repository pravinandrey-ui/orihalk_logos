/**
 * Цель записи результата агента — единственный резолвер главы.
 *
 * Почему отдельный модуль: предложение текста, диалог внешнего этапа и доставка
 * прозы раньше читали `activeChapterId` **в момент применения**, а модель
 * работала на номере главы, зафиксированном на старте. Автор переключал главу в
 * дереве во время стрима — и ответ уезжал в чужой текст (или в первую главу,
 * если активной не было). Теперь «для какой главы создано» — часть контракта
 * предложения/диалога (`TextProposalState.chapterId`,
 * `ExternalDialogState.chapterId`), а читает главу только этот резолвер.
 *
 * Модуль чистый: без стора и React — на нём стоит юнит-тест, а вызывающих мест
 * ровно три. Никаких фолбэков «первая глава» здесь нет и быть не должно:
 * подстановка чужой главы — это и есть тихая потеря текста.
 */
import type { Book, Chapter } from '../types/book';

/** Глава по id — или `null`, если её больше нет в книге (удалена, сменилась книга). */
export function resolveApplyChapter(
  book: Book | null | undefined,
  chapterId: string | null | undefined
): Chapter | null {
  if (!book || !chapterId) return null;
  return book.chapters.find(chapter => chapter.id === chapterId) ?? null;
}

/**
 * Глава, для которой открывается диалог внешнего этапа.
 *
 * `chapterNumber` — номер главы прогона (пауза `pendingExternalStage` несёт
 * именно номер, а не id: автор мог переключить главу, пока прогон ждал). Номер
 * назван явно → ищем только по нему: подстановка активной главы вернула бы ту
 * ошибку, ради которой модуль и появился. Без номера — прежнее поведение
 * ручного запуска: активная глава, иначе первая.
 */
export function resolveStageChapter(
  book: Book | null | undefined,
  activeChapterId: string | null | undefined,
  chapterNumber?: number
): Chapter | null {
  if (!book) return null;
  if (chapterNumber !== undefined) {
    return book.chapters.find(chapter => chapter.number === chapterNumber) ?? null;
  }
  return resolveApplyChapter(book, activeChapterId) ?? book.chapters[0] ?? null;
}
