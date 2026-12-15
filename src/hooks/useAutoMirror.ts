/**
 * Зеркало рукописи на устройство: подъём очереди и значимые триггеры.
 *
 * Книга по-прежнему пишется **только** через `useBookStore`; зеркало читает уже
 * собранный документ (`getBookById` / `currentBook`) и сериализует его тем же
 * конвертом, что и ручная выгрузка (`exportBookBackupJson`). Второго пути
 * записи нет: любая копия на диске — производная документа произведения.
 *
 * Что считается значимым событием:
 *  - любая правка открытой книги (через очередь с throttle — не на каждый символ);
 *  - смена книги (покинутую дописываем сразу, новую — по факту открытия);
 *  - завершение главы (изменились `stageMarks`) — здесь же кольцевая копия;
 *  - конец прогона генерации — `captureMirrorBackup` из `useContinuousGeneration`;
 *  - `pagehide`/уход в фон — очередь (`installMirrorLifecycle`).
 */
import { useEffect, useRef } from 'react';
import type { Book } from '../types/book';
import { useBookStore } from '../stores/useBookStore';
import { getBookById } from '../utils/storage';
import { exportBookBackupJson } from '../utils/workspaceTransfer';
import { getBoolPref } from '../utils/uiPrefs';
import { STORAGE_KEYS } from '../utils/storageKeys';
import { reportError } from '../utils/errorReporter';
import {
  browserFolderChannel,
  configureMirrorQueue,
  flushMirror,
  installMirrorLifecycle,
  isOpfsAvailable,
  openMirrorRoot,
  queryFolderPermission,
  readOpfsRoot,
  requestMirror,
  writeMirrorFiles,
  writeRingBackup,
  createOpfsRingTarget,
  getDirectoryHandle,
  mirrorFileNames,
  mirrorMetaJson,
  sweepFolderFiles,
  type FolderChannel,
  type MirrorFiles,
  type MirrorQueueIo,
} from '../utils/storage/mirrorIndex';

/** Документ книги для записи: текущий из стора свежее собранного из записей. */
function readBook(bookId: string): Book | null {
  const current = useBookStore.getState().currentBook;
  if (current && current.id === bookId) return current;
  return getBookById(bookId);
}

function buildFiles(book: Book): MirrorFiles {
  return {
    names: mirrorFileNames(book),
    // Зеркало пишется каждые несколько секунд: компактный JSON вдвое меньше
    // ручного pretty-бэкапа и не раздувает OPFS/папку автора.
    bookJson: exportBookBackupJson(book, { compact: true }),
    metaJson: mirrorMetaJson(book, Date.now()),
    bookUpdatedAt: typeof book.updatedAt === 'number' ? book.updatedAt : 0,
  };
}

/**
 * Папка на диске как шов `FolderChannel`: канал один — выбранный handle
 * браузера. Папка пригодна к записи, только если разрешение уже дано: `prompt`
 * молча пропускаем — запрос разрешения возможен лишь из жеста, поэтому в
 * интерфейсе есть кнопка «Разрешить доступ».
 */
async function writableFolder(): Promise<FolderChannel | null> {
  const handle = await getDirectoryHandle();
  if (!handle) return null;
  const permission = await queryFolderPermission(handle);
  if (permission === 'prompt' || permission === 'denied') return null;
  return browserFolderChannel(handle);
}

const ringTarget = createOpfsRingTarget();

/**
 * Последнее имя файла по книге — «сессия», а не книга.
 *
 * Нужно ровно для одного решения: убирать ли старый файл в папке автора. Имя
 * файла — производная названия, а перечислять папку на каждую запись (каждые
 * 5 секунд на книгу) незачем: уборка нужна только когда имя изменилось.
 */
const lastNameByBook = new Map<string, string>();

function createMirrorIo(): MirrorQueueIo {
  return {
    supported: () => isOpfsAvailable(),
    enabled: () => getBoolPref(STORAGE_KEYS.mirrorEnabled, true),
    read(bookId) {
      const book = readBook(bookId);
      return book ? buildFiles(book) : null;
    },
    async write(files) {
      const root = await readOpfsRoot();
      const opfs = root ? await openMirrorRoot(root) : null;
      const folder = await writableFolder();
      const result = await writeMirrorFiles({ opfs, folder }, files, error => {
        // Папка — бонус: её отказ не делает зеркало сломанным, но и не теряется.
        reportError(error, 'storage:mirror-folder', { silent: true });
      });
      // «Одна книга — один файл»: новое имя записано, старое убираем. Ошибки
      // уборки не делают запись сломанной — файл книги уже лёг.
      const bookId = files.names.bookDir;
      const previousName = lastNameByBook.get(bookId);
      lastNameByBook.set(bookId, files.names.folderFile);
      if (folder && result.folder && previousName && previousName !== files.names.folderFile) {
        try {
          await sweepFolderFiles(folder, bookId, files.names.folderFile);
        } catch (error) {
          reportError(error, 'storage:mirror-sweep', { silent: true });
        }
      }
      // `null` — папки не было (писать туда нечего), `false` — папка есть, файл не лёг.
      return {
        opfs: result.opfs,
        folder: folder ? result.folder : null,
        folderConflict: result.folderConflict,
      };
    },
  };
}

/**
 * Кольцевая копия книги в OPFS. Вызывается на завершении главы и на выходе из
 * сессии генерации: «три последние копии» — страховка от испорченной правки.
 */
export async function captureMirrorBackup(bookId: string, reason = 'chapter-done'): Promise<void> {
  if (!getBoolPref(STORAGE_KEYS.mirrorEnabled, true)) return;
  if (!isOpfsAvailable()) return;
  const book = readBook(bookId);
  if (!book) return;
  try {
    await writeRingBackup(ringTarget, bookId, exportBookBackupJson(book));
  } catch (error) {
    reportError(error, `storage:mirror-backup:${reason}`, { silent: true });
  }
}

/** Отпечаток отметок этапов: по нему видно, что глава дошла до конца. */
function stageMarksSignature(book: Book): string {
  return book.chapters
    .map(chapter => {
      const analysis = Object.keys(chapter.stageMarks?.analysis ?? {}).length;
      const revision = Object.keys(chapter.stageMarks?.revision ?? {}).length;
      return `${chapter.id}:${analysis}/${revision}`;
    })
    .join('|');
}

/**
 * Поднимает зеркало в рабочей зоне. `bookId` — открытая книга: смена книги
 * дописывает покинутую, а не молча забывает её.
 */
export function useAutoMirror(bookId: string | null): void {
  const previousBookRef = useRef<string | null>(null);
  const marksRef = useRef<string>('');

  useEffect(() => {
    configureMirrorQueue(createMirrorIo());
    installMirrorLifecycle();
    return () => configureMirrorQueue(null);
  }, []);

  useEffect(() => {
    const previous = previousBookRef.current;
    previousBookRef.current = bookId;
    if (previous && previous !== bookId) {
      requestMirror(previous, 'book-switch');
      void flushMirror('book-switch');
    }
    if (bookId) requestMirror(bookId, 'book-open');
  }, [bookId]);

  useEffect(() => {
    const current = useBookStore.getState().currentBook;
    marksRef.current = current ? stageMarksSignature(current) : '';

    return useBookStore.subscribe((state, previousState) => {
      const book = state.currentBook;
      const previous = previousState.currentBook;
      if (!book || book === previous) return;

      requestMirror(book.id, 'edit');

      const marks = stageMarksSignature(book);
      // Отметки появились или изменились — этап главы закрыт, пишем кольцо.
      if (marksRef.current && marks !== marksRef.current) {
        void captureMirrorBackup(book.id, 'chapter-done');
      }
      marksRef.current = marks;
    });
  }, []);
}
