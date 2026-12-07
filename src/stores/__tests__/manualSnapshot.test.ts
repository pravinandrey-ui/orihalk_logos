import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { stubWebStorage } from '../../test/helpers/storage';
import { makeBook, makeChapter } from '../../test/factories';
import { materializeSnapshot } from '../../utils/chapterHistory';

/**
 * Журнал версий и ручная правка: **одна сессия = один срез**.
 *
 * Редактор снимает срез только на первом сохранении сессии, дальше пишет текст
 * без срезов. Иначе набор абзаца вытеснял бы весь журнал за одну минуту, а
 * «Откатить» возвращал бы к тексту десятисекундной давности. Здесь проверяется
 * именно этот контракт стора — так, как его зовёт `ChapterEditor`.
 */

beforeEach(() => {
  vi.resetModules();
  stubWebStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function setup(content = 'Исходный текст главы.') {
  const { useBookStore } = await import('../useBookStore');
  const book = makeBook({
    id: 'book-1',
    chapters: [makeChapter({ id: 'c1', title: 'Глава 1', plan: '', content })],
    createdAt: 0,
    updatedAt: 0,
  });
  useBookStore.setState({ currentBook: book });
  return useBookStore;
}

/** Первое сохранение сессии: срез «до изменений» с источником «ручная». */
function saveFirstOfSession(
  store: Awaited<ReturnType<typeof setup>>,
  content: string
): void {
  store
    .getState()
    .updateChapterContent('c1', content, true, 'Ручная правка — до изменений', undefined, undefined, undefined, 'manual');
}

describe('ручная правка и журнал версий', () => {
  it('одна сессия правки даёт ровно один срез', async () => {
    const store = await setup();

    saveFirstOfSession(store, 'Исходный текст главы. Правка.');
    store.getState().updateChapterContent('c1', 'Исходный текст главы. Правка дважды.', false);
    store.getState().updateChapterContent('c1', 'Исходный текст главы. Правка трижды.', false);

    const saved = store.getState().currentBook!.chapters[0];
    expect(saved.contentHistory).toHaveLength(1);
    expect(saved.contentHistory[0].source).toBe('manual');
    expect(saved.contentHistory[0].description).toBe('Ручная правка — до изменений');
    // Срез хранит текст, который был до правки, — иначе откат бессмысленен.
    expect(materializeSnapshot(saved.contentHistory, saved.contentHistory[0].id)).toBe(
      'Исходный текст главы.'
    );
  });

  it('новая сессия добавляет второй срез, не съедая первый', async () => {
    const store = await setup();

    saveFirstOfSession(store, 'Текст после первой сессии.');
    store.getState().updateChapterContent('c1', 'Текст после первой сессии, ещё правка.', false);

    saveFirstOfSession(store, 'Текст после второй сессии.');

    const saved = store.getState().currentBook!.chapters[0];
    expect(saved.contentHistory).toHaveLength(2);
    expect(materializeSnapshot(saved.contentHistory, saved.contentHistory[0].id)).toBe(
      'Текст после первой сессии, ещё правка.'
    );
    expect(materializeSnapshot(saved.contentHistory, saved.contentHistory[1].id)).toBe(
      'Исходный текст главы.'
    );
  });

  it('флаш при уходе из главы сохраняет срез вместе с текстом', async () => {
    const store = await setup();

    // Пользователь печатал и ушёл из главы: дебаунс не успел, стор держит старый текст.
    saveFirstOfSession(store, 'Недописанный, но сохранённый текст.');

    const saved = store.getState().currentBook!.chapters[0];
    expect(saved.content).toBe('Недописанный, но сохранённый текст.');
    expect(saved.contentHistory).toHaveLength(1);
    expect(materializeSnapshot(saved.contentHistory, saved.contentHistory[0].id)).toBe(
      'Исходный текст главы.'
    );
  });

  it('откат помечает срез как «revert» и сохраняет текст до отката', async () => {
    const store = await setup();

    saveFirstOfSession(store, 'Версия, к которой вернёмся.');
    const firstId = store.getState().currentBook!.chapters[0].contentHistory[0].id;
    store.getState().updateChapterContent('c1', 'Текущая версия текста.', false);

    store.getState().revertChapterVersion('c1', firstId);

    const saved = store.getState().currentBook!.chapters[0];
    expect(saved.content).toBe('Исходный текст главы.');
    expect(saved.contentHistory[0].source).toBe('revert');
    expect(materializeSnapshot(saved.contentHistory, saved.contentHistory[0].id)).toBe(
      'Текущая версия текста.'
    );
  });
});
