/**
 * Запись файлов зеркала: OPFS и выбранная автором папка.
 *
 * Два обещания, два формата имён:
 *  - **OPFS** — служебный каталог `orichalc-logos/<bookId>/book.json` и
 *    `meta.json`. Это защита от «очистил кэш — потерял рукопись», файл видит
 *    только приложение.
 *  - **Папка автора** — один файл `Орихалк Логос/<Название> (<id>).json`, тот
 *    же конверт, что и ручная выгрузка, поэтому файл импортируется штатным
 *    «Импортом» без особых правил.
 *
 * Запись атомарная там, где браузер это умеет (`createWritable` во временный
 * файл + `move()`): оборванная запись не должна оставить половину рукописи.
 * В Safari/Firefox `move()` нет — пишем напрямую, но всё равно через
 * `createWritable`, который усекает файл.
 */
import { reportError } from '../errorReporter';
import {
  MIRROR_ROOT,
  MIRROR_BACKUPS_DIR,
  MIRROR_BOOK_FILE,
  MIRROR_FOLDER_ROOT,
  MIRROR_META_FILE,
  readOpfsRoot,
  sanitizeFileSegment,
} from './mirrorSupport';
import type { FolderChannel, MirrorDirHandle } from './mirrorTypes';
import type { Book } from '../../types/book';

/** Имена файлов одной книги в обоих местах. */
interface MirrorFileNames {
  /** Каталог книги в OPFS: `<bookId>`. */
  bookDir: string;
  /** `book.json` — документ книги. */
  bookFile: string;
  /** `meta.json` — короткая шапка для человека и диагностики. */
  metaFile: string;
  /** Имя файла в папке автора: `Название (id).json`. */
  folderFile: string;
}

/** Что именно пишем: содержимое уже сериализовано вызывающим слоем. */
export interface MirrorFiles {
  names: MirrorFileNames;
  bookJson: string;
  metaJson: string;
  /** Время последней правки локальной книги — для проверки свежести папки. */
  bookUpdatedAt: number;
}

/** Куда удалось записать: `false` — место недоступно, а не «не пробовали». */
export interface MirrorWriteResult {
  opfs: boolean;
  folder: boolean;
  /** В папке более новая версия: файл не перезаписан. */
  folderConflict: boolean;
}

/** Куда писать. `null` — места нет (OPFS недоступен, папка не выбрана). */
interface MirrorWriteTargets {
  opfs: MirrorDirHandle | null;
  /** Папка на диске: браузерный handle или десктопные команды — один шов. */
  folder: FolderChannel | null;
}

/**
 * Имя файла из названия книги: убираем то, что запрещено в файловых системах,
 * и ограничиваем длину — длинные названия не должны упираться в лимит пути.
 */
export function mirrorFileNameFrom(title: string, bookId: string): string {
  const base = sanitizeFileSegment(title) || 'Книга';
  return `${base} (${bookId}).json`;
}

/** Имена файлов книги — одна функция на оба места. */
export function mirrorFileNames(book: Pick<Book, 'id' | 'title'>): MirrorFileNames {
  return {
    bookDir: book.id,
    bookFile: MIRROR_BOOK_FILE,
    metaFile: MIRROR_META_FILE,
    folderFile: mirrorFileNameFrom(book.title, book.id),
  };
}

/**
 * `meta.json` — шапка рядом с документом: по ней видно, что за книга лежит в
 * каталоге, не открывая весь JSON.
 */
export function mirrorMetaJson(book: Book, at: number): string {
  const meta = {
    id: book.id,
    title: book.title,
    updatedAt: book.updatedAt,
    mirroredAt: at,
    writtenChapters: book.chapters.filter(chapter => (chapter.content || '').trim().length > 0)
      .length,
    chapters: book.chapters.length,
    schemaVersion: book.schemaVersion ?? null,
  };
  return JSON.stringify(meta, null, 2);
}

/** Что известно о последней записи книги из её `meta.json`. */
interface MirrorMetaFacts {
  /** Время последней записи зеркала; `null` — файла нет или он нечитаем. */
  mirroredAt: number | null;
  /** Название книги на момент записи; `null` — файла нет. */
  title: string | null;
}

/**
 * Факт последней записи — с диска, а не из памяти.
 *
 * Снимок очереди (`mirrorQueue`) живёт до перезагрузки, поэтому без этого
 * чтения строка состояния после F5 всегда говорила бы «ещё не записано» при
 * живом файле в OPFS. Отсутствие `meta.json` — не сбой: зеркало ещё не писало.
 */
export async function readMirrorMeta(bookId: string): Promise<MirrorMetaFacts> {
  const root = await readOpfsRoot();
  if (!root) return { mirroredAt: null, title: null };
  try {
    const mirrorRoot = await root.getDirectoryHandle(MIRROR_ROOT, { create: false });
    const bookDir = await mirrorRoot.getDirectoryHandle(bookId, { create: false });
    const handle = await bookDir.getFileHandle(MIRROR_META_FILE, { create: false });
    const read = handle.getFile?.bind(handle);
    if (!read) return { mirroredAt: null, title: null };
    const text = await (await read()).text();
    const parsed = JSON.parse(text) as { mirroredAt?: unknown; title?: unknown };
    return {
      mirroredAt: typeof parsed.mirroredAt === 'number' ? parsed.mirroredAt : null,
      title: typeof parsed.title === 'string' ? parsed.title : null,
    };
  } catch {
    // Нет каталога, нет файла, битый JSON — всё это «записи ещё не было».
    return { mirroredAt: null, title: null };
  }
}

async function createWritableFile(
  dir: MirrorDirHandle,
  name: string,
  content: string
): Promise<void> {
  const fileHandle = await dir.getFileHandle(name, { create: true });
  const writable = await fileHandle.createWritable();
  try {
    await writable.write(content);
  } finally {
    await writable.close();
  }
}

/**
 * Атомарная запись файла. Порядок: временный файл → `move()` поверх целевого.
 * Если `move()` нет (Safari/Firefox) — прямая запись через `createWritable`.
 */
export async function writeFileAtomic(
  dir: MirrorDirHandle,
  name: string,
  content: string
): Promise<void> {
  const fileHandle = await dir.getFileHandle(name, { create: true });
  if (typeof fileHandle.move !== 'function') {
    await createWritableFile(dir, name, content);
    return;
  }

  const tmpName = `${name}.tmp`;
  await createWritableFile(dir, tmpName, content);
  const tmp = await dir.getFileHandle(tmpName, { create: true });
  if (typeof tmp.move !== 'function') {
    await createWritableFile(dir, name, content);
    await dir.removeEntry(tmpName).catch(() => undefined);
    return;
  }
  try {
    await tmp.move(dir, name);
  } catch {
    // `move()` не перезаписывает существующий файл: убираем старый и пробуем
    // снова. Старый не удаляем безвозвратно — уводим в `.bak`, чтобы второй
    // отказ `move()` не оставил книгу без файла.
    const backupName = `${name}.bak`;
    let hadExisting = false;
    try {
      const existing = await dir.getFileHandle(name, { create: false });
      if (typeof existing.move === 'function') {
        await existing.move(dir, backupName);
        hadExisting = true;
      }
    } catch {
      // Целевого файла нет (или move недоступен) — бэкапить нечего.
    }
    try {
      await tmp.move(dir, name);
      if (hadExisting) await dir.removeEntry(backupName).catch(() => undefined);
    } catch (error) {
      if (hadExisting) {
        try {
          const backup = await dir.getFileHandle(backupName, { create: false });
          if (typeof backup.move === 'function') await backup.move(dir, name);
        } catch {
          // Восстановить не удалось — исходная ошибка важнее, её и бросаем.
        }
      }
      throw error;
    }
  } finally {
    await dir.removeEntry(tmpName).catch(() => undefined);
  }
}

/** Каталог книги в OPFS: `orichalc-logos/<bookId>`. */
async function openBookDir(
  opfsRoot: MirrorDirHandle,
  bookId: string
): Promise<MirrorDirHandle> {
  return opfsRoot.getDirectoryHandle(bookId, { create: true });
}

/**
 * Время правки книги в файле папки. Принимает и конверт выгрузки, и «сырой»
 * документ старых версий. `null` — файл нечитаем или времени в нём нет.
 */
export function folderBookUpdatedAt(text: string | null): number | null {
  if (!text) return null;
  try {
    const parsed = JSON.parse(text) as {
      book?: { updatedAt?: unknown };
      updatedAt?: unknown;
    } | null;
    const value = parsed?.book?.updatedAt ?? parsed?.updatedAt;
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * Записать зеркало в оба места.
 *
 * Ошибка OPFS пробрасывается: это основная защита рукописи, и очередь обязана
 * показать её в плашке. Ошибка папки автора — не повод считать зеркало
 * сломанным: она гасится в `reportError` вызывающего слоя, а `folder: false`
 * честно говорит, что в папку не записали.
 *
 * Перед записью в папку читается её файл. Если в нём более свежая версия книги
 * (например, правка на другой машине или из облачной синхронизации), файл
 * **не перезаписывается** — локальная рукопись при этом остаётся целой, а
 * автор видит конфликт и решает его импортом. Нечитаемый файл тоже не трогаем.
 */
export async function writeMirrorFiles(
  targets: MirrorWriteTargets,
  files: MirrorFiles,
  onFolderError?: (error: unknown) => void
): Promise<MirrorWriteResult> {
  let opfs = false;
  let folder = false;
  let folderConflict = false;

  if (targets.opfs) {
    const bookDir = await openBookDir(targets.opfs, files.names.bookDir);
    await writeFileAtomic(bookDir, files.names.bookFile, files.bookJson);
    await writeFileAtomic(bookDir, files.names.metaFile, files.metaJson);
    opfs = true;
  }

  if (targets.folder) {
    try {
      let existing: string | null = null;
      if (targets.folder.read) {
        existing = await targets.folder.read(files.names.folderFile);
      }
      if (existing !== null) {
        const externalAt = folderBookUpdatedAt(existing);
        if (externalAt === null || externalAt > files.bookUpdatedAt) {
          folderConflict = true;
          return { opfs, folder, folderConflict };
        }
      }
      await targets.folder.write(files.names.folderFile, files.bookJson);
      folder = true;
    } catch (error) {
      onFolderError?.(error);
    }
  }

  return { opfs, folder, folderConflict };
}

/** Корень зеркала в OPFS (создаётся по требованию). */
export async function openMirrorRoot(root: MirrorDirHandle): Promise<MirrorDirHandle> {
  return root.getDirectoryHandle(MIRROR_ROOT, { create: true });
}

/**
 * Подпись выбранной папки: что автор увидит в «Сохранности».
 * Если он выбрал саму папку «Орихалк Логос», не удваиваем имя.
 */
export function folderLabelFor(pickedName: string): string {
  return pickedName === MIRROR_FOLDER_ROOT ? pickedName : `${pickedName}/${MIRROR_FOLDER_ROOT}`;
}

/**
 * Куда именно пишем в папке автора: подпапка `Орихалк Логос`, чтобы файлы
 * рукописи не смешивались с тем, что уже лежит в выбранном каталоге.
 */
export async function openFolderRoot(picked: MirrorDirHandle): Promise<MirrorDirHandle> {
  if (picked.name === MIRROR_FOLDER_ROOT) return picked;
  return picked.getDirectoryHandle(MIRROR_FOLDER_ROOT, { create: true });
}

/**
 * Единственная реализация шва `FolderChannel`: выбранный handle браузера плюс
 * атомарная запись. Десктопного канала (системный диалог Rust) больше нет —
 * вызывающий слой по-прежнему не знает, откуда handle.
 */
export function browserFolderChannel(picked: MirrorDirHandle): FolderChannel {
  return {
    label: folderLabelFor(picked.name),
    async write(name, content) {
      const root = await openFolderRoot(picked);
      await writeFileAtomic(root, name, content);
    },
    async read(name) {
      const root = await openFolderRoot(picked);
      try {
        const handle = await root.getFileHandle(name, { create: false });
        const getFile = handle.getFile?.bind(handle);
        if (!getFile) return null;
        return await (await getFile()).text();
      } catch (error) {
        // Файла ещё нет — это норма. Другие отказы (нет разрешения, диск)
        // пробрасываются: писать поверх непрочитанного файла нельзя.
        if ((error as { name?: string })?.name === 'NotFoundError') return null;
        throw error;
      }
    },
    async remove(name) {
      const root = await openFolderRoot(picked);
      await root.removeEntry(name);
    },
    async list() {
      const root = await openFolderRoot(picked);
      const entries = root.entries?.bind(root);
      if (!entries) return [];
      const names: string[] = [];
      for await (const [name, entry] of entries()) {
        if (entry.kind === 'file') names.push(name);
      }
      return names;
    },
  };
}

/**
 * Уборка старых файлов книги в папке автора: «одна книга — один файл».
 *
 * Имя файла — производная названия (`<Название> (<id>).json`), поэтому после
 * переименования в папке оказались бы две копии одной книги. Хвост ` (<id>)`
 * делает поиск точным: чужие книги не трогаются, `keep` остаётся на месте.
 *
 * Отказ удаления не считается провалом записи: файл книги уже лёг, а лишняя
 * копия — не потеря. Ошибка уходит в журнал, а не в лицо автору.
 */
export async function sweepFolderFiles(
  channel: FolderChannel,
  bookId: string,
  keep: string
): Promise<string[]> {
  if (typeof channel.list !== 'function' || typeof channel.remove !== 'function') return [];
  const suffix = ` (${bookId}).json`;
  const names = await channel.list();
  const removed: string[] = [];
  for (const name of names) {
    if (name === keep || !name.endsWith(suffix)) continue;
    try {
      await channel.remove(name);
      removed.push(name);
    } catch (error) {
      reportError(error, 'storage:mirror-sweep', { silent: true });
    }
  }
  return removed;
}

/** Каталог кольцевых копий: `orichalc-logos/backups/<bookId>`. */
export async function openBackupsDir(
  opfsRoot: MirrorDirHandle,
  bookId: string
): Promise<MirrorDirHandle> {
  const backups = await opfsRoot.getDirectoryHandle(MIRROR_BACKUPS_DIR, { create: true });
  return backups.getDirectoryHandle(bookId, { create: true });
}
