import { beforeEach, describe, expect, it } from 'vitest';
import {
  EDITOR_DRAFT_MAX_BYTES,
  EDITOR_DRAFT_TTL_MS,
  clearEditorDraft,
  listEditorDrafts,
  readEditorDraft,
  saveEditorDraft,
} from '../editorDrafts';
import { STORAGE_KEYS } from '../storageKeys';
import { stubWebStorage } from '../../test/helpers/storage';

/**
 * Черновик-щит редактора: переживает аварию, но не вечно.
 *
 * Три обещания: адрес главы живёт в ключе (книга+глава не путаются), старая или
 * битая запись не показывается и удаляется, гигантский текст не сохраняется
 * обрезанным.
 */
let local: Storage;

beforeEach(() => {
  ({ local } = stubWebStorage());
});

describe('черновик редактора', () => {
  it('сохраняет и читает текст главы по адресу книга+глава', () => {
    expect(saveEditorDraft('book-1', 'chapter-1', 'Новый абзац.', 1_000)).toBe(true);

    expect(readEditorDraft('book-1', 'chapter-1', 2_000)).toEqual({
      bookId: 'book-1',
      chapterId: 'chapter-1',
      text: 'Новый абзац.',
      savedAt: 1_000,
    });
    // Чужая глава и чужая книга не видят черновик.
    expect(readEditorDraft('book-1', 'chapter-2', 2_000)).toBeNull();
    expect(readEditorDraft('book-2', 'chapter-1', 2_000)).toBeNull();
    expect(local.getItem(`${STORAGE_KEYS.editorDraftPrefix}book-1:chapter-1`)).toBe(
      JSON.stringify({ text: 'Новый абзац.', savedAt: 1_000 })
    );
  });

  it('удаляет черновик главы и не трогает соседние', () => {
    saveEditorDraft('book-1', 'chapter-1', 'Первый', 1_000);
    saveEditorDraft('book-1', 'chapter-2', 'Второй', 1_000);

    clearEditorDraft('book-1', 'chapter-1');

    expect(readEditorDraft('book-1', 'chapter-1', 2_000)).toBeNull();
    expect(readEditorDraft('book-1', 'chapter-2', 2_000)?.text).toBe('Второй');
  });

  it('просроченный черновик считается мусором и удаляется при чтении', () => {
    saveEditorDraft('book-1', 'chapter-1', 'Текст', 1_000);

    // Ровно TTL — ещё не «старше», живёт.
    expect(readEditorDraft('book-1', 'chapter-1', 1_000 + EDITOR_DRAFT_TTL_MS)).not.toBeNull();
    expect(readEditorDraft('book-1', 'chapter-1', 1_000 + EDITOR_DRAFT_TTL_MS + 1)).toBeNull();
    // Чтение не просто скрыло запись, а убрало её из хранилища.
    expect(local.length).toBe(0);
  });

  it('битая запись читается как отсутствующая и удаляется', () => {
    local.setItem(`${STORAGE_KEYS.editorDraftPrefix}book-1:chapter-1`, '{не json');
    expect(readEditorDraft('book-1', 'chapter-1', 1_000)).toBeNull();
    expect(local.length).toBe(0);

    local.setItem(
      `${STORAGE_KEYS.editorDraftPrefix}book-1:chapter-1`,
      JSON.stringify({ text: 42, savedAt: 'вчера' })
    );
    expect(readEditorDraft('book-1', 'chapter-1', 1_000)).toBeNull();
    expect(local.length).toBe(0);
  });

  it('пустой текст не сохраняется: восстанавливать нечего', () => {
    expect(saveEditorDraft('book-1', 'chapter-1', '', 1_000)).toBe(false);
    // Одни пробелы — тот же пустой черновик: восстановление стёрло бы главу.
    expect(saveEditorDraft('book-1', 'chapter-1', '   \n', 1_000)).toBe(false);
    expect(local.length).toBe(0);
  });

  it('гигантский текст не сохраняется обрезанным', () => {
    const atLimit = 'x'.repeat(EDITOR_DRAFT_MAX_BYTES / 2);
    expect(saveEditorDraft('book-1', 'chapter-1', atLimit, 1_000)).toBe(true);
    expect(saveEditorDraft('book-1', 'chapter-1', `${atLimit}x`, 2_000)).toBe(false);
    // Прошлый целый черновик не затёрт полукопией.
    expect(readEditorDraft('book-1', 'chapter-1', 3_000)?.text).toBe(atLimit);
  });

  it('перечисляет живые черновики свежими первыми и чистит просроченные', () => {
    saveEditorDraft('book-1', 'chapter-1', 'Старый', 1_000);
    saveEditorDraft('book-2', 'chapter-1', 'Свежий', 3_000);
    saveEditorDraft('book-3', 'chapter-1', 'Просроченный', 0);
    // Чужой ключ на том же origin не черновик.
    local.setItem('чужой-ключ', 'x');

    const drafts = listEditorDrafts(EDITOR_DRAFT_TTL_MS + 1);

    expect(drafts.map(draft => draft.text)).toEqual(['Свежий', 'Старый']);
    expect(drafts[0]).toMatchObject({ bookId: 'book-2', chapterId: 'chapter-1' });
    expect(readEditorDraft('book-3', 'chapter-1', EDITOR_DRAFT_TTL_MS + 1)).toBeNull();
  });
});
