/**
 * Копия книги — действие стора книги.
 *
 * Живёт отдельным слоем по тому же шву, что `wizardDraftActions` и
 * `chapterHistoryActions`: фабрика получает `set`/`get` того же стора, поэтому
 * книга по-прежнему пишется единственным путём (`saveBookToStorage`), а
 * `useBookStore.ts` не растёт.
 *
 * Три решения:
 *  - **копия не открывается.** Переключение книги сбрасывает сессию правки;
 *    копию создают «на потом», а работа продолжается в исходной книге;
 *  - **читается закрытая книга.** `readBookById` работает и для книги, которая
 *    не открыта в рабочей зоне;
 *  - **вложения копируются байтами.** Обложка и иллюстрации живут в scope книги
 *    (`assetRecordKey(bookId, assetId)`), поэтому без копирования копия показала
 *    бы «файл не найден». Сбой квоты копию не отменяет — но говорит отдельно.
 */
import type { StoreApi } from 'zustand';
import type { Book } from '../types/book';
import type { BookState } from './useBookStore';
import {
  getBookList,
  readBookById,
  saveBookToStorage,
  withBookHistories,
} from '../utils/storage';
import { listAssets, putAsset } from '../utils/storage/assetStore';
import { buildBookCopy } from '../utils/bookCopy';
import { reportError } from '../utils/errorReporter';
import { showError, showInfo } from '../utils/toast';

export interface CopyActions {
  /**
   * Создать копию книги по id (открытой или закрытой). Возвращает копию или
   * `null`, если создать не удалось — тогда автор уже увидел причину.
   */
  copyBook: (sourceId: string) => Promise<Book | null>;
}

/**
 * Перенести вложения книги в scope копии. Идентификатор вложения переиспользуем:
 * ключ записи включает `bookId`, поэтому `cover.assetId` и маркеры иллюстраций
 * в тексте остаются валидными без переписывания книги.
 */
async function copyBookAssets(sourceId: string, copyId: string): Promise<number> {
  const assets = await listAssets(sourceId);
  let failed = 0;
  for (const asset of assets) {
    const result = await putAsset({ ...asset, bookId: copyId });
    if (!result.ok) failed += 1;
  }
  return failed;
}

export function createCopyActions(
  set: StoreApi<BookState>['setState'],
  get: StoreApi<BookState>['getState']
): CopyActions {
  return {
    copyBook: async sourceId => {
      const state = get();
      const source =
        state.currentBook?.id === sourceId ? state.currentBook : await readBookById(sourceId);
      if (!source) {
        showError('Не удалось прочитать книгу для копии');
        return null;
      }

      // В памяти может лежать только «хвост» журнала версий: копия обязана
      // получить цепочки целиком, иначе её счётчик версий обещал бы срезы,
      // которых в копии нет.
      const [complete] = await withBookHistories([source]);
      const copy = buildBookCopy(complete ?? source);
      const saved = saveBookToStorage(copy);
      if (!saved.success) {
        showError(saved.error ?? 'Не удалось сохранить копию книги');
        return null;
      }

      let failedAssets: number;
      try {
        failedAssets = await copyBookAssets(sourceId, copy.id);
      } catch (error) {
        reportError(error, 'book.copy.assets', { silent: true });
        failedAssets = -1;
      }

      // Индекс книг: `saveBookToStorage` уже положил копию первой в список.
      set({ bookList: getBookList() });

      if (failedAssets !== 0) {
        // Копия есть, но картинки поехали не все: это не отменяет книгу, но
        // автор должен знать, что обложка копии может оказаться пустой.
        showInfo('Копия создана, но вложения скопировать не удалось — хранилище заполнено');
      }
      return copy;
    },
  };
}
