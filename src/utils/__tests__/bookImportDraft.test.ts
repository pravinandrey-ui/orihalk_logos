import { describe, expect, it } from 'vitest';
import {
  BOOK_IMPORT_DRAFT_TTL_MS,
  BOOK_IMPORT_DRAFT_VERSION,
  reviveDraft,
  serializeDraft,
  type DraftInput,
} from '../bookImport/draft';
import type { ParsedManuscript } from '../manuscriptImport/types';

/**
 * Черновик разбора: переживает перезагрузку, но не вечно.
 *
 * Три обещания: в записи нет глав (они производные от марок), просроченная и
 * битая запись читаются как `null` (мастер начнётся с файла, а не упадёт), а
 * живой прогон после перезагрузки становится паузой.
 */
const manuscript: ParsedManuscript = {
  format: 'txt',
  fileName: 'roman.txt',
  suggestedTitle: 'Тихий роман',
  suggestedGenre: 'проза',
  chapters: [
    { title: 'Глава 1', text: 'Первый абзац.' },
    { title: 'Глава 2', text: 'Второй абзац.' },
  ],
  markup: {
    paragraphs: [
      { text: 'Глава 1', heading: true },
      { text: 'Первый абзац.', heading: false },
      { text: 'Глава 2', heading: true },
      { text: 'Второй абзац.', heading: false },
    ],
    marks: [
      { paragraph: 0, title: 'Глава 1', heading: true, head: true },
      { paragraph: 2, title: 'Глава 2', heading: true },
    ],
  },
  warnings: [],
  bytes: 200,
  chars: 200,
};

function input(patch: Partial<DraftInput> = {}): DraftInput {
  return {
    step: 'analysis',
    rightsConfirmed: true,
    mode: 'fast',
    channel: 'external',
    status: 'running',
    markup: manuscript.markup,
    manuscript,
    windows: [{ index: 0, chapterNumbers: [1, 2], chars: 200 }],
    results: [],
    issueDecisions: {},
    activeWindow: 0,
    meta: null,
    styleHints: null,
    answerDraft: '',
    ...patch,
  };
}

describe('черновик импорта книги', () => {
  it('сериализуется без глав и стека отмены, живой прогон становится паузой', () => {
    const draft = serializeDraft(input(), 1_000);
    expect(draft).not.toBeNull();
    if (!draft) return;

    expect(draft.version).toBe(BOOK_IMPORT_DRAFT_VERSION);
    expect(draft.savedAt).toBe(1_000);
    expect(draft.status).toBe('paused');
    // Глав в записи нет: они пересобираются из марок.
    expect('chapters' in draft).toBe(false);
    expect('history' in draft).toBe(false);
    expect(JSON.stringify(draft)).not.toContain('"history"');
  });

  it('читается обратно и восстанавливает шаг и наборы', () => {
    const draft = serializeDraft(input({ answerDraft: '{"a":1}' }), 1_000);
    const revived = reviveDraft(draft, 2_000);

    expect(revived).not.toBeNull();
    expect(revived?.step).toBe('analysis');
    expect(revived?.manuscript.fileName).toBe('roman.txt');
    expect(revived?.windows).toHaveLength(1);
    expect(revived?.answerDraft).toBe('{"a":1}');
  });

  it('просроченная запись отбрасывается по TTL', () => {
    const draft = serializeDraft(input(), 1_000);
    expect(reviveDraft(draft, 1_000 + BOOK_IMPORT_DRAFT_TTL_MS)).not.toBeNull();
    expect(reviveDraft(draft, 1_000 + BOOK_IMPORT_DRAFT_TTL_MS + 1)).toBeNull();
  });

  it('битая и чужая по версии запись — null, а не падение', () => {
    expect(reviveDraft(null)).toBeNull();
    expect(reviveDraft('строка')).toBeNull();
    expect(reviveDraft({})).toBeNull();
    expect(reviveDraft({ version: BOOK_IMPORT_DRAFT_VERSION + 1, savedAt: 1 })).toBeNull();
    expect(
      reviveDraft({ version: BOOK_IMPORT_DRAFT_VERSION, savedAt: 1, markup: {}, manuscript: {} })
    ).toBeNull();
  });

  it('без рукописи черновика нет: сохранять нечего', () => {
    expect(serializeDraft(input({ manuscript: null }))).toBeNull();
  });

  it('решения по замечаниям переживают сохранение и чтение', () => {
    const draft = serializeDraft(
      input({ issueDecisions: { '1|logic|Мария не помнит дорогу.': 'ignored' } }),
      1_000
    );
    const revived = reviveDraft(draft, 2_000);

    expect(revived?.issueDecisions).toEqual({ '1|logic|Мария не помнит дорогу.': 'ignored' });
  });

  it('старый черновик без поля читается как «всё в книгу», а не как сброс', () => {
    const draft = serializeDraft(input(), 1_000);
    expect(draft).not.toBeNull();
    if (!draft) return;
    const legacy = { ...draft } as Record<string, unknown>;
    delete legacy.issueDecisions;

    expect(reviveDraft(legacy, 2_000)?.issueDecisions).toEqual({});
  });
});
