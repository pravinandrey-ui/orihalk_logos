import { afterEach, describe, expect, it, vi } from 'vitest';
import { readMirrorMeta } from '../storage/mirrorWriter';
import type { MirrorDirHandle, MirrorFileHandle } from '../storage/mirrorTypes';

/**
 * «Записано в 12:30» читается с диска, а не из памяти.
 *
 * Снимок очереди зеркала живёт до перезагрузки, поэтому после F5 единственный
 * источник факта — `meta.json` книги в OPFS. Тест держит три состояния: файл
 * есть, файла нет (ещё не писали) и файл битый — оба последних обязаны быть
 * тихим «записи не было», а не падением.
 */

const DIR_OPFS = 'orichalc-logos';
const BOOK_ID = 'book-1';

function fakeRoot(metaText: string | null): MirrorDirHandle {
  const file: MirrorFileHandle | null =
    metaText === null
      ? null
      : {
          name: 'meta.json',
          kind: 'file',
          async createWritable() {
            return { write: async () => undefined, close: async () => undefined };
          },
          async getFile() {
            return { text: async () => String(metaText) };
          },
        };

  const bookDir: MirrorDirHandle = {
    name: BOOK_ID,
    kind: 'directory',
    async getDirectoryHandle() {
      throw new Error('в каталоге книги нет подкаталогов');
    },
    async getFileHandle() {
      if (!file) throw new Error('нет meta.json');
      return file;
    },
    async removeEntry() {
      throw new Error('нечего удалять');
    },
  };

  const mirrorRoot: MirrorDirHandle = {
    name: DIR_OPFS,
    kind: 'directory',
    async getDirectoryHandle(name) {
      if (name !== BOOK_ID) throw new Error('нет каталога книги');
      return bookDir;
    },
    async getFileHandle() {
      throw new Error('в корне зеркала нет файлов');
    },
    async removeEntry() {
      throw new Error('нечего удалять');
    },
  };

  return {
    name: 'opfs',
    kind: 'directory',
    async getDirectoryHandle(name) {
      if (name !== DIR_OPFS) throw new Error('нет корня зеркала');
      return mirrorRoot;
    },
    async getFileHandle() {
      throw new Error('в корне OPFS нет файлов');
    },
    async removeEntry() {
      throw new Error('нечего удалять');
    },
  };
}

function stubOpfs(root: MirrorDirHandle, fail = false): void {
  vi.stubGlobal('navigator', {
    storage: {
      getDirectory: async () => {
        if (fail) throw new Error('OPFS недоступен');
        return root;
      },
    },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('readMirrorMeta', () => {
  it('читает время последней записи и название книги', async () => {
    stubOpfs(
      fakeRoot(JSON.stringify({ id: BOOK_ID, title: 'Черновик', mirroredAt: 1_770_000_100_000 }))
    );
    await expect(readMirrorMeta(BOOK_ID)).resolves.toEqual({
      mirroredAt: 1_770_000_100_000,
      title: 'Черновик',
    });
  });

  it('без meta.json говорит «записи не было», а не падает', async () => {
    stubOpfs(fakeRoot(null));
    await expect(readMirrorMeta(BOOK_ID)).resolves.toEqual({ mirroredAt: null, title: null });
  });

  it('битый JSON — тоже «записи не было»', async () => {
    stubOpfs(fakeRoot('{ это не json'));
    await expect(readMirrorMeta(BOOK_ID)).resolves.toEqual({ mirroredAt: null, title: null });
  });

  it('недоступный OPFS не ломает строку состояния', async () => {
    stubOpfs(fakeRoot(null), true);
    await expect(readMirrorMeta(BOOK_ID)).resolves.toEqual({ mirroredAt: null, title: null });
  });
});
