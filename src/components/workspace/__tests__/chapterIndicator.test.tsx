import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChapterIndicator, resolveChapterSaveState } from '../ChapterIndicator';
import {
  attachDriver,
  detachDriver,
  flushMemoryCache,
  recordSet,
} from '../../../utils/storage/memoryCache';
import { createEmulatedRecordStore } from '../../../utils/storage/recordEmulation';
import { chapterRecordKey } from '../../../utils/storage/recordKeys';
import { makeFakeDriver, type FakeDriver } from '../../../utils/__tests__/storage/fakeDriver';
import { makeChapter } from '../../../test/factories';
import type { Chapter } from '../../../types/book';

/**
 * Индикатор сохранения: «Сохранено» показывается только тогда, когда редактор
 * закончил правку, записи в кэше нет и сброс не идёт. Редактор помечает главу
 * сохранённой раньше, чем запись рукописи доходит до драйвера, — этот зазор
 * и проверяется здесь.
 */

let driver: FakeDriver;
let chapter: Chapter;

beforeEach(() => {
  driver = makeFakeDriver();
  attachDriver(driver, createEmulatedRecordStore(driver));
  chapter = makeChapter({ number: 3, content: 'Текст главы.' });
});

afterEach(() => {
  detachDriver();
});

function saveState(markup: string): string | null {
  return markup.match(/data-save-state="([^"]+)"/)?.[1] ?? null;
}

function render(): string {
  return renderToStaticMarkup(<ChapterIndicator chapter={chapter} />);
}

describe('resolveChapterSaveState', () => {
  it('показывает сохранение, пока редактор держит отложенный ввод', () => {
    expect(resolveChapterSaveState('saving', { pending: 0, flushing: false, error: null })).toBe(
      'saving'
    );
  });

  it('не верит статусу редактора, пока запись книг отложена в кэше', () => {
    expect(resolveChapterSaveState('saved', { pending: 1, flushing: false, error: null })).toBe(
      'saving'
    );
  });

  it('не показывает успех, пока сброс снятую очередь не подтвердил', () => {
    expect(resolveChapterSaveState('saved', { pending: 0, flushing: true, error: null })).toBe(
      'saving'
    );
  });

  it('ошибка перекрывает и редактор, и отложенную запись, и повтор', () => {
    expect(resolveChapterSaveState('saving', { pending: 1, flushing: true, error: new Error() })).toBe(
      'error'
    );
  });

  it('возвращает «Сохранено» только в чистом состоянии', () => {
    expect(resolveChapterSaveState('saved', { pending: 0, flushing: false, error: null })).toBe(
      'saved'
    );
  });
});

describe('ChapterIndicator: отложенная запись рукописи', () => {
  it('не показывает «Сохранено», пока запись главы ждёт сброса', () => {
    recordSet('chapters', chapterRecordKey('book-1', chapter.id), chapter.content ?? '');

    const markup = render();
    expect(saveState(markup)).toBe('saving');
    expect(markup).toContain('aria-label="Сохранение…"');
  });

  it('не показывает «Сохранено», пока драйвер подтверждает сброс', async () => {
    const records = createEmulatedRecordStore(driver);
    const putMany = records.putMany.bind(records);
    let release: (() => void) | null = null;
    records.putMany = async (store, entries) => {
      await new Promise<void>(resolve => {
        release = resolve;
      });
      await putMany(store, entries);
    };
    attachDriver(driver, records);
    recordSet('chapters', chapterRecordKey('book-1', chapter.id), chapter.content ?? '');

    const flush = flushMemoryCache();
    for (let i = 0; i < 20 && !release; i += 1) {
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    expect(release, 'putMany должен быть вызван').toBeTruthy();
    expect(saveState(render())).toBe('saving');

    (release as (() => void) | null)?.();
    await flush;
    expect(saveState(render())).toBe('saved');
  });

  it('показывает ошибку записи вместо «Сохранено» и после повтора', async () => {
    driver.failRecordWrites = true;
    recordSet('chapters', chapterRecordKey('book-1', chapter.id), chapter.content ?? '');

    await flushMemoryCache();
    expect(saveState(render())).toBe('error');
    expect(render()).toContain('aria-label="Не сохранено"');

    driver.failRecordWrites = false;
    await flushMemoryCache();
    expect(saveState(render())).toBe('saved');
  });
});
