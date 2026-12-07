import { describe, expect, it } from 'vitest';
import {
  WORKSPACE_COPIES_DIR,
  WORKSPACE_COPIES_KEEP,
  isWorkspaceCopyName,
  listWorkspaceCopies,
  readWorkspaceCopy,
  workspaceCopyDay,
  workspaceCopyName,
  writeWorkspaceCopy,
} from '../workspaceCopies';
import type { MirrorDirHandle, MirrorFileHandle, MirrorWritable } from '../storage/mirrorTypes';

/**
 * Суточные копии пространства: имена, список, чтение и «последние семь».
 *
 * Фейковый каталог даёт то, на чём держится вся логика: перечисление файлов и
 * `getFile()` для чтения. Размер копии — необязательная роскошь браузера,
 * поэтому он тоже проверяется (`null`, когда `getFile` нет).
 */

interface FakeDir {
  handle: MirrorDirHandle;
  files: Map<string, string>;
  dirs: Map<string, FakeDir>;
}

type ReadableFileHandle = MirrorFileHandle & {
  getFile(): Promise<{ size: number; text(): Promise<string> }>;
};

function fakeDirectory(name = 'dir'): FakeDir {
  const files = new Map<string, string>();
  const dirs = new Map<string, FakeDir>();

  const makeFile = (fileName: string): ReadableFileHandle =>
    ({
      name: fileName,
      kind: 'file',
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
      async getFile() {
        const content = files.get(fileName);
        if (content === undefined) throw new Error(`нет файла ${fileName}`);
        return { size: content.length, text: async () => content };
      },
      async move(_parent, target) {
        const content = files.get(fileName);
        if (content === undefined) throw new Error('источник переименования отсутствует');
        files.set(target, content);
        files.delete(fileName);
      },
    }) as ReadableFileHandle;

  const handle: MirrorDirHandle = {
    name,
    kind: 'directory',
    async getDirectoryHandle(child) {
      const existing = dirs.get(child);
      if (existing) return existing.handle;
      const created = fakeDirectory(child);
      dirs.set(child, created);
      return created.handle;
    },
    async getFileHandle(fileName) {
      return makeFile(fileName);
    },
    async removeEntry(child) {
      if (!files.delete(child)) throw new Error(`нет записи ${child}`);
    },
    async *entries() {
      for (const key of [...files.keys()]) yield [key, makeFile(key)];
      for (const [key, value] of dirs) yield [key, value.handle];
    },
  };

  return { handle, files, dirs };
}

/** Локальная полночь: имя файла — календарные сутки автора, а не UTC. */
function day(year: number, month: number, date: number): number {
  return new Date(year, month - 1, date).getTime();
}

describe('имена суточных копий', () => {
  it('имя — дата, один файл на сутки', () => {
    const at = day(2026, 11, 1) + 14 * 60 * 60 * 1000;
    expect(workspaceCopyName(at)).toBe('пространство-2026-11-01.json');
    expect(workspaceCopyName(at)).toBe(workspaceCopyName(day(2026, 11, 1) + 60_000));
  });

  it('имя разбирается обратно в начало суток', () => {
    expect(workspaceCopyDay('пространство-2026-11-01.json')).toBe(day(2026, 11, 1));
  });

  it('чужие файлы не считаются копиями', () => {
    expect(isWorkspaceCopyName('пространство-2026-11-01.json')).toBe(true);
    expect(isWorkspaceCopyName('Книга (book-1).json')).toBe(false);
    expect(isWorkspaceCopyName('пространство-2026-11-01.json.tmp')).toBe(false);
    expect(workspaceCopyDay('Книга (book-1).json')).toBeNull();
  });
});

describe('список копий в папке', () => {
  it('каталога нет — копий нет, это не ошибка', async () => {
    const folder = fakeDirectory('Орихалк Логос');
    expect(await listWorkspaceCopies(folder.handle)).toEqual([]);
  });

  it('свежие сверху, посторонние файлы не попадают', async () => {
    const folder = fakeDirectory('Орихалк Логос');
    folder.dirs.set(WORKSPACE_COPIES_DIR, fakeDirectory(WORKSPACE_COPIES_DIR));
    const copiesDir = folder.dirs.get(WORKSPACE_COPIES_DIR)!;
    copiesDir.files.set('пространство-2026-10-31.json', '{"a":1}');
    copiesDir.files.set('пространство-2026-11-01.json', '{"a":2}');
    copiesDir.files.set('заметка.txt', 'не наша');

    const list = await listWorkspaceCopies(folder.handle);

    expect(list.map(copy => copy.name)).toEqual([
      'пространство-2026-11-01.json',
      'пространство-2026-10-31.json',
    ]);
    expect(list[0].bytes).toBe('{"a":2}'.length);
  });
});

describe('запись копии', () => {
  it('кладёт файл в подпапку «Пространство»', async () => {
    const folder = fakeDirectory('Орихалк Логос');

    const copy = await writeWorkspaceCopy(folder.handle, '{"books":[]}', day(2026, 11, 1));

    expect(copy.name).toBe('пространство-2026-11-01.json');
    expect(folder.dirs.get(WORKSPACE_COPIES_DIR)?.files.get(copy.name)).toBe('{"books":[]}');
  });

  it('повторная запись в тот же день перезаписывает свою же копию', async () => {
    const folder = fakeDirectory('Орихалк Логос');

    await writeWorkspaceCopy(folder.handle, 'старое', day(2026, 11, 1));
    await writeWorkspaceCopy(folder.handle, 'новое', day(2026, 11, 1) + 3_600_000);

    const copiesDir = folder.dirs.get(WORKSPACE_COPIES_DIR)!;
    expect([...copiesDir.files.keys()]).toEqual(['пространство-2026-11-01.json']);
    expect(copiesDir.files.get('пространство-2026-11-01.json')).toBe('новое');
  });

  it('держит последние семь копий и убирает старые', async () => {
    const folder = fakeDirectory('Орихалк Логос');

    for (let index = 1; index <= WORKSPACE_COPIES_KEEP + 2; index += 1) {
      await writeWorkspaceCopy(folder.handle, `{"day":${index}}`, day(2026, 10, index));
    }

    const list = await listWorkspaceCopies(folder.handle);
    expect(list).toHaveLength(WORKSPACE_COPIES_KEEP);
    expect(list.map(copy => copy.name)).not.toContain('пространство-2026-10-01.json');
    expect(list.map(copy => copy.name)).not.toContain('пространство-2026-10-02.json');
  });
});

describe('чтение копии', () => {
  it('отдаёт текст по имени', async () => {
    const folder = fakeDirectory('Орихалк Логос');
    await writeWorkspaceCopy(folder.handle, '{"books":[]}', day(2026, 11, 1));

    expect(await readWorkspaceCopy(folder.handle, 'пространство-2026-11-01.json')).toBe(
      '{"books":[]}'
    );
  });

  it('чужое имя читать не пытается', async () => {
    const folder = fakeDirectory('Орихалк Логос');
    expect(await readWorkspaceCopy(folder.handle, 'Книга (book-1).json')).toBeNull();
  });

  it('отсутствующий файл — null, а не исключение', async () => {
    const folder = fakeDirectory('Орихалк Логос');
    folder.dirs.set(WORKSPACE_COPIES_DIR, fakeDirectory(WORKSPACE_COPIES_DIR));
    expect(await readWorkspaceCopy(folder.handle, 'пространство-2026-11-01.json')).toBeNull();
  });
});
