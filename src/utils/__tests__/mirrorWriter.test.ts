import { describe, expect, it } from 'vitest';
import {
  browserFolderChannel,
  folderBookUpdatedAt,
  folderLabelFor,
  mirrorFileNameFrom,
  mirrorFileNames,
  mirrorMetaJson,
  sweepFolderFiles,
  writeFileAtomic,
  writeMirrorFiles,
} from '../storage/mirrorWriter';
import type {
  FolderChannel,
  MirrorDirHandle,
  MirrorFileHandle,
  MirrorWritable,
} from '../storage/mirrorTypes';
import type { Book } from '../../types/book';

/**
 * Запись зеркала: атомарность и имена файлов.
 *
 * Фейковый каталог воспроизводит главное свойство настоящего: файл получает
 * содержимое только после `close()` (как `createWritable`), а `move()` умеет
 * отказать при существующем получателе. Так видно и «пишем через .tmp», и
 * «оборванная запись не оставляет половину рукописи».
 */

interface FakeDir {
  handle: MirrorDirHandle;
  files: Map<string, string>;
  dirs: Map<string, FakeDir>;
}

interface FakeOptions {
  /** `false` — браузер без `move()` (Safari/Firefox). */
  move?: boolean;
  /** Сколько первых `move()` завершатся ошибкой «файл существует». */
  moveRejectsTimes?: number;
  /** Сколько `move()` именно в `book.json` завершатся ошибкой (для отката). */
  rejectTargetMoveTimes?: number;
}

function fakeDirectory(name = 'dir', options: FakeOptions = {}): FakeDir {
  const files = new Map<string, string>();
  const dirs = new Map<string, FakeDir>();
  let moveRejections = options.moveRejectsTimes ?? 0;
  let targetRejections = options.rejectTargetMoveTimes ?? 0;

  const handle: MirrorDirHandle = {
    name,
    kind: 'directory',
    async getDirectoryHandle(child) {
      const existing = dirs.get(child);
      if (existing) return existing.handle;
      const created = fakeDirectory(child, options);
      dirs.set(child, created);
      return created.handle;
    },
    async getFileHandle(fileName, fileOptions) {
      if (fileOptions?.create !== true && !files.has(fileName)) {
        throw Object.assign(new Error('нет файла'), { name: 'NotFoundError' });
      }
      const file: MirrorFileHandle = {
        name: fileName,
        kind: 'file',
        async getFile() {
          return { text: async () => files.get(fileName) ?? '' };
        },
        async createWritable(): Promise<MirrorWritable> {
          let buffer = files.get(fileName) ?? '';
          return {
            write: async (data: string) => {
              buffer = data;
            },
            close: async () => {
              files.set(fileName, buffer);
            },
          };
        },
      };
      if (options.move !== false) {
        file.move = async (_parent, target) => {
          if (target === 'book.json' && targetRejections > 0) {
            targetRejections -= 1;
            throw new Error('NoModificationAllowedError');
          }
          if (moveRejections > 0) {
            moveRejections -= 1;
            throw new Error('NoModificationAllowedError');
          }
          const content = files.get(fileName);
          if (content === undefined) throw new Error('источник переименования отсутствует');
          files.set(target, content);
          files.delete(fileName);
        };
      }
      return file;
    },
    async removeEntry(child) {
      if (!files.delete(child)) throw new Error(`нет записи ${child}`);
    },
    // Перечисление содержимого: по нему уборка находит старый файл книги.
    async *entries() {
      for (const fileName of files.keys()) {
        yield [fileName, { name: fileName, kind: 'file' } as MirrorFileHandle] as [
          string,
          MirrorFileHandle,
        ];
      }
      for (const [childName, child] of dirs) {
        yield [childName, child.handle] as [string, MirrorDirHandle];
      }
    },
  };

  return { handle, files, dirs };
}

function fakeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: 'book-1',
    title: 'Рукопись: часть 1',
    updatedAt: 1_770_000_000_000,
    chapters: [],
    ...overrides,
  } as unknown as Book;
}

describe('имена файлов зеркала', () => {
  it('в папке автора — «Название (id).json» без запрещённых символов', () => {
    expect(mirrorFileNameFrom('Рукопись: часть 1', 'book-1')).toBe(
      'Рукопись часть 1 (book-1).json'
    );
  });

  it('пустое название не ломает путь', () => {
    expect(mirrorFileNameFrom('   ', 'book-1')).toBe('Книга (book-1).json');
  });

  it('в OPFS — каталог книги и постоянные имена', () => {
    expect(mirrorFileNames(fakeBook())).toEqual({
      bookDir: 'book-1',
      bookFile: 'book.json',
      metaFile: 'meta.json',
      folderFile: 'Рукопись часть 1 (book-1).json',
    });
  });

  it('подпись папки не удваивает «Орихалк Логос»', () => {
    expect(folderLabelFor('Рукописи')).toBe('Рукописи/Орихалк Логос');
    expect(folderLabelFor('Орихалк Логос')).toBe('Орихалк Логос');
  });

  it('meta.json называет книгу, не открывая документ', () => {
    const meta = JSON.parse(mirrorMetaJson(fakeBook(), 1_770_000_100_000));
    expect(meta).toMatchObject({
      id: 'book-1',
      title: 'Рукопись: часть 1',
      mirroredAt: 1_770_000_100_000,
      chapters: 0,
      writtenChapters: 0,
    });
  });
});

describe('writeFileAtomic', () => {
  it('пишет через временный файл и переименовывает', async () => {
    const dir = fakeDirectory();
    await writeFileAtomic(dir.handle, 'book.json', '{"a":1}');
    expect(dir.files.get('book.json')).toBe('{"a":1}');
    expect(dir.files.has('book.json.tmp')).toBe(false);
  });

  it('без move() (Safari, Firefox) пишет напрямую', async () => {
    const dir = fakeDirectory('dir', { move: false });
    await writeFileAtomic(dir.handle, 'book.json', '{"a":2}');
    expect(dir.files.get('book.json')).toBe('{"a":2}');
    expect([...dir.files.keys()]).toEqual(['book.json']);
  });

  it('move() с существующим получателем повторяется после удаления', async () => {
    const dir = fakeDirectory('dir', { moveRejectsTimes: 1 });
    dir.files.set('book.json', 'старое');
    await writeFileAtomic(dir.handle, 'book.json', 'новое');
    expect(dir.files.get('book.json')).toBe('новое');
    expect(dir.files.has('book.json.tmp')).toBe(false);
    expect(dir.files.has('book.json.bak')).toBe(false);
  });

  it('второй отказ move() возвращает старый файл, а не удаляет его', async () => {
    const dir = fakeDirectory('dir', { rejectTargetMoveTimes: 2 });
    dir.files.set('book.json', 'старое');
    await expect(writeFileAtomic(dir.handle, 'book.json', 'новое')).rejects.toThrow();
    expect(dir.files.get('book.json')).toBe('старое');
    expect(dir.files.has('book.json.bak')).toBe(false);
    expect(dir.files.has('book.json.tmp')).toBe(false);
  });
});

describe('folderBookUpdatedAt', () => {
  it('читает время и из конверта, и из сырого документа', () => {
    expect(folderBookUpdatedAt(JSON.stringify({ book: { updatedAt: 12 } }))).toBe(12);
    expect(folderBookUpdatedAt(JSON.stringify({ updatedAt: 9 }))).toBe(9);
  });

  it('битый или безымянный файл — null', () => {
    expect(folderBookUpdatedAt('{')).toBeNull();
    expect(folderBookUpdatedAt('{}')).toBeNull();
    expect(folderBookUpdatedAt(null)).toBeNull();
  });
});

describe('writeMirrorFiles', () => {
  const files = {
    names: mirrorFileNames(fakeBook()),
    bookJson: '{"book":true}',
    metaJson: '{"meta":true}',
    bookUpdatedAt: 1_000,
  };

  it('пишет документ и шапку в каталог книги OPFS', async () => {
    const root = fakeDirectory('orichalc-logos');
    const result = await writeMirrorFiles({ opfs: root.handle, folder: null }, files);
    expect(result).toEqual({ opfs: true, folder: false, folderConflict: false });
    expect(root.dirs.get('book-1')?.files.get('book.json')).toBe('{"book":true}');
    expect(root.dirs.get('book-1')?.files.get('meta.json')).toBe('{"meta":true}');
  });

  it('пишет тот же конверт в папку автора', async () => {
    const root = fakeDirectory('orichalc-logos');
    const folder = fakeDirectory('Орихалк Логос');
    const result = await writeMirrorFiles(
      { opfs: root.handle, folder: browserFolderChannel(folder.handle) },
      files
    );
    expect(result).toEqual({ opfs: true, folder: true, folderConflict: false });
    expect(folder.files.get('Рукопись часть 1 (book-1).json')).toBe('{"book":true}');
  });

  it('не затирает более новую версию в папке и честно называет конфликт', async () => {
    const root = fakeDirectory('orichalc-logos');
    const folder = fakeDirectory('Орихалк Логос');
    const name = 'Рукопись часть 1 (book-1).json';
    const external = JSON.stringify({ book: { id: 'book-1', updatedAt: 2_000 } });
    folder.files.set(name, external);

    const result = await writeMirrorFiles(
      { opfs: root.handle, folder: browserFolderChannel(folder.handle) },
      files
    );

    expect(result).toEqual({ opfs: true, folder: false, folderConflict: true });
    expect(folder.files.get(name)).toBe(external);
    // OPFS — внутренняя копия, она обновляется независимо от конфликта папки.
    expect(root.dirs.get('book-1')?.files.get('book.json')).toBe('{"book":true}');
  });

  it('пишет поверх более старой версии в папке', async () => {
    const folder = fakeDirectory('Орихалк Логос');
    folder.files.set(
      'Рукопись часть 1 (book-1).json',
      JSON.stringify({ book: { id: 'book-1', updatedAt: 500 } })
    );

    const result = await writeMirrorFiles(
      { opfs: null, folder: browserFolderChannel(folder.handle) },
      files
    );

    expect(result).toEqual({ opfs: false, folder: true, folderConflict: false });
    expect(folder.files.get('Рукопись часть 1 (book-1).json')).toBe('{"book":true}');
  });

  it('не перезаписывает нечитаемый файл папки', async () => {
    const folder = fakeDirectory('Орихалк Логос');
    folder.files.set('Рукопись часть 1 (book-1).json', 'битый JSON');

    const result = await writeMirrorFiles(
      { opfs: null, folder: browserFolderChannel(folder.handle) },
      files
    );

    expect(result).toEqual({ opfs: false, folder: false, folderConflict: true });
    expect(folder.files.get('Рукопись часть 1 (book-1).json')).toBe('битый JSON');
  });

  it('отказ папки не отменяет зеркало в OPFS', async () => {
    const root = fakeDirectory('orichalc-logos');
    const broken = {
      label: 'Рукописи/Орихалк Логос',
      write: async () => {
        throw new Error('нет доступа');
      },
    };
    const errors: unknown[] = [];
    const result = await writeMirrorFiles({ opfs: root.handle, folder: broken }, files, error =>
      errors.push(error)
    );
    expect(result).toEqual({ opfs: true, folder: false, folderConflict: false });
    expect(errors).toHaveLength(1);
  });

  it('ошибка OPFS пробрасывается: это основная защита рукописи', async () => {
    const broken: MirrorDirHandle = {
      ...fakeDirectory().handle,
      getDirectoryHandle: async () => {
        throw new Error('квота');
      },
    };
    await expect(writeMirrorFiles({ opfs: broken, folder: null }, files)).rejects.toThrow('квота');
  });
});

describe('sweepFolderFiles', () => {
  it('убирает старый файл книги и не трогает «keep» и чужие файлы', async () => {
    const folder = fakeDirectory('Орихалк Логос');
    folder.files.set('Старое название (book-1).json', '{"старое":true}');
    folder.files.set('Новое название (book-1).json', '{"новое":true}');
    folder.files.set('Другая книга (book-2).json', '{"чужая":true}');
    folder.files.set('заметки автора.txt', 'не наше');

    const removed = await sweepFolderFiles(
      browserFolderChannel(folder.handle),
      'book-1',
      'Новое название (book-1).json'
    );

    expect(removed).toEqual(['Старое название (book-1).json']);
    expect([...folder.files.keys()].sort()).toEqual([
      'Другая книга (book-2).json',
      'Новое название (book-1).json',
      'заметки автора.txt',
    ]);
  });

  it('удаляет все прежние копии одной книги, если имён накопилось несколько', async () => {
    const folder = fakeDirectory('Орихалк Логос');
    folder.files.set('Первое (book-1).json', '{}');
    folder.files.set('Второе (book-1).json', '{}');
    folder.files.set('Третье (book-1).json', '{}');

    const removed = await sweepFolderFiles(
      browserFolderChannel(folder.handle),
      'book-1',
      'Третье (book-1).json'
    );

    expect(removed.sort()).toEqual(['Второе (book-1).json', 'Первое (book-1).json']);
    expect([...folder.files.keys()]).toEqual(['Третье (book-1).json']);
  });

  it('отказ удаления не роняет запись: файл книги уже лёг', async () => {
    const channel: FolderChannel = {
      label: 'Рукописи/Орихалк Логос',
      write: async () => undefined,
      list: async () => ['Старое (book-1).json'],
      remove: async () => {
        throw new Error('нет доступа');
      },
    };

    await expect(
      sweepFolderFiles(channel, 'book-1', 'Новое (book-1).json')
    ).resolves.toEqual([]);
  });

  it('канал без list/remove — не повод падать: уборки просто нет', async () => {
    const channel: FolderChannel = {
      label: 'Рукописи/Орихалк Логос',
      write: async () => undefined,
    };

    await expect(sweepFolderFiles(channel, 'book-1', 'Книга (book-1).json')).resolves.toEqual([]);
  });
});
