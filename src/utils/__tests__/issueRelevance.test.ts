import { describe, expect, it } from 'vitest';
import { TEST_NOW, makeBook, makeChapter } from '../../test/factories';
import type { ChapterRunInfo } from '../../types/analysis';
import type { BookIssue } from '../bookIssue';
import { notificationIssues } from '../bookIssue';
import {
  CHAPTER_IN_PROGRESS_WORDS,
  STARTED_WORDS,
  explainIssueSuppression,
  hasWorldRun,
  isBookStarted,
  selectNotificationIssues,
} from '../issueRelevance';

/**
 * Уместность предупреждений.
 *
 * Ключевое обещание: бейдж советует «что делать сейчас», а не перечисляет всё,
 * что вообще не так. Реестр причин при этом не меняется — те же причины
 * остаются в «Аналитике».
 */

const words = (count: number) => Array.from({ length: count }, () => 'слово').join(' ');

function runWith(kinds: Array<'plan' | 'prose' | 'world'>): ChapterRunInfo {
  return {
    textUpdatedAt: TEST_NOW,
    stages: kinds.map(kind => ({
      agentId: kind === 'world' ? 'entityExtractor' : kind === 'prose' ? 'writer' : 'outliner',
      kind,
      channel: 'api' as const,
      finishedAt: TEST_NOW,
      meta: {
        provider: 'deepseek',
        model: 'deepseek-chat',
        promptOverride: false,
        promptVersion: 1,
      },
    })),
  };
}

function issue(code: BookIssue['code'], overrides: Partial<BookIssue> = {}): BookIssue {
  return {
    code,
    layer: 'idea',
    severity: 'warning',
    certainty: 'fact',
    title: 'Причина',
    occurrences: 1,
    systemic: false,
    ...overrides,
  };
}

describe('isBookStarted', () => {
  it('пустая книга не начата', () => {
    const book = makeBook({ chapters: [makeChapter({ content: '' })] });
    expect(isBookStarted(book)).toBe(false);
  });

  it('пара слов — ещё не начало', () => {
    const book = makeBook({ chapters: [makeChapter({ content: words(40) })] });
    expect(isBookStarted(book)).toBe(false);
  });

  it('прогон «Текста» — книга начата даже на коротком фрагменте', () => {
    const book = makeBook({
      chapters: [makeChapter({ content: words(20), run: runWith(['plan', 'prose']) })],
    });
    expect(isBookStarted(book)).toBe(true);
  });

  it(`от ${STARTED_WORDS} слов книга считается начатой`, () => {
    const book = makeBook({ chapters: [makeChapter({ content: words(STARTED_WORDS) })] });
    expect(isBookStarted(book)).toBe(true);
  });
});

describe('hasWorldRun', () => {
  it('без прогона «Мира» — false', () => {
    const book = makeBook({ chapters: [makeChapter({ content: words(500) })] });
    expect(hasWorldRun(book)).toBe(false);
  });

  it('провенанс этапа «Мир» — true', () => {
    const book = makeBook({
      chapters: [makeChapter({ content: words(500), run: runWith(['prose', 'world']) })],
    });
    expect(hasWorldRun(book)).toBe(true);
  });
});

describe('selectNotificationIssues', () => {
  it('только начал печатать — бейджа нет вовсе', () => {
    const chapter = makeChapter({ content: words(20), plan: '' });
    const book = makeBook({ chapters: [chapter] });
    const issues = [
      issue('no-brief'),
      issue('no-style'),
      issue('chapter-without-plan', { chapterId: chapter.id }),
    ];

    expect(selectNotificationIssues(issues, book, chapter.id)).toEqual([]);
    expect(explainIssueSuppression(issues[0], book, chapter.id)).toBe('book-not-started');
  });

  it('глава ещё пишется — «текст есть, плана нет» подождёт', () => {
    const chapter = makeChapter({ content: words(CHAPTER_IN_PROGRESS_WORDS - 10), plan: '' });
    const book = makeBook({ chapters: [chapter] });
    const found = issue('chapter-without-plan', { chapterId: chapter.id });

    expect(explainIssueSuppression(found, book, chapter.id)).toBe('chapter-in-progress');
    expect(selectNotificationIssues([found], book, chapter.id)).toEqual([]);
  });

  it('глава написана — «текст есть, плана нет» уместно', () => {
    const chapter = makeChapter({ content: words(CHAPTER_IN_PROGRESS_WORDS + 50), plan: '' });
    const book = makeBook({ chapters: [chapter] });
    const found = issue('chapter-without-plan', { chapterId: chapter.id });

    expect(explainIssueSuppression(found, book, chapter.id)).toBeNull();
    expect(selectNotificationIssues([found], book, chapter.id)).toHaveLength(1);
  });

  it('импортированная рукопись не требует планов у загруженных глав', () => {
    const chapter = makeChapter({ number: 1, content: words(CHAPTER_IN_PROGRESS_WORDS + 50) });
    const book = makeBook({
      chapters: [chapter],
      importSource: {
        format: 'fb2',
        fileName: 'book.fb2',
        bytes: 1000,
        importedAt: TEST_NOW,
        mode: 'fast',
        channel: 'heuristic',
        chaptersAnalyzed: 0,
        chapterCount: 1,
      },
    });
    const found = issue('chapter-without-plan', { chapterId: chapter.id });
    expect(explainIssueSuppression(found, book, chapter.id)).toBe('imported-book');
    expect(selectNotificationIssues([found, issue('no-brief')], book, chapter.id)).toEqual([]);
  });

  it('старый импорт без chapterCount различает главы по времени записи', () => {
    const imported = makeChapter({
      number: 1,
      content: words(CHAPTER_IN_PROGRESS_WORDS + 50),
      contentUpdatedAt: TEST_NOW - 10_000,
    });
    const later = makeChapter({
      number: 2,
      content: words(CHAPTER_IN_PROGRESS_WORDS + 50),
      plan: '',
      contentUpdatedAt: TEST_NOW + 10_000,
    });
    const book = makeBook({
      chapters: [imported, later],
      importSource: {
        format: 'fb2',
        fileName: 'book.fb2',
        bytes: 1000,
        importedAt: TEST_NOW,
        mode: 'fast',
        channel: 'heuristic',
        chaptersAnalyzed: 0,
      },
    });
    expect(
      explainIssueSuppression(
        issue('chapter-without-plan', { chapterId: imported.id }),
        book,
        imported.id
      )
    ).toBe('imported-book');
    expect(
      explainIssueSuppression(
        issue('chapter-without-plan', { chapterId: later.id }),
        book,
        later.id
      )
    ).toBeNull();
  });

  it('новая глава после импорта снова требует плана', () => {
    const imported = makeChapter({ number: 1, content: words(CHAPTER_IN_PROGRESS_WORDS + 50) });
    const added = makeChapter({ number: 2, content: words(CHAPTER_IN_PROGRESS_WORDS + 50), plan: '' });
    const book = makeBook({
      chapters: [imported, added],
      importSource: {
        format: 'fb2',
        fileName: 'book.fb2',
        bytes: 1000,
        importedAt: TEST_NOW,
        mode: 'fast',
        channel: 'heuristic',
        chaptersAnalyzed: 0,
        chapterCount: 1,
      },
    });
    const found = issue('chapter-without-plan', { chapterId: added.id });
    expect(explainIssueSuppression(found, book, added.id)).toBeNull();
  });

  it('книга уже пишется — бриф и стиль уместны', () => {
    const book = makeBook({
      chapters: [makeChapter({ content: words(STARTED_WORDS + 50) })],
    });
    const issues = [issue('no-brief'), issue('no-style')];

    expect(selectNotificationIssues(issues, book, null)).toHaveLength(2);
  });

  it('«Мир» ни разу не запускался — Библия «не отстаёт», она пуста по замыслу', () => {
    const chapter = makeChapter({ content: words(STARTED_WORDS + 50) });
    const book = makeBook({ chapters: [chapter] });
    const found = issue('bible-stale');

    expect(explainIssueSuppression(found, book, chapter.id)).toBe('world-never-ran');
    expect(selectNotificationIssues([found], book, chapter.id)).toEqual([]);
  });

  it('последняя написанная глава — отставание Библии ещё не мешает шагу', () => {
    const chapter = makeChapter({
      content: words(STARTED_WORDS + 50),
      run: runWith(['prose', 'world']),
    });
    const book = makeBook({ chapters: [chapter] });
    const found = issue('bible-stale', { chapterId: chapter.id, chapterNumber: 1 });

    expect(explainIssueSuppression(found, book, chapter.id)).toBe('frontier-not-reached');
    expect(selectNotificationIssues([found], book, chapter.id)).toEqual([]);
  });

  it('впереди глава с планом — «Библия отстаёт от текста» уместно', () => {
    const chapter = makeChapter({
      content: words(STARTED_WORDS + 50),
      run: runWith(['prose', 'world']),
    });
    const next = makeChapter({ number: 2, content: '', plan: 'Новая сцена.' });
    const book = makeBook({ chapters: [chapter, next] });
    const found = issue('bible-stale', { chapterId: chapter.id, chapterNumber: 1 });

    expect(explainIssueSuppression(found, book, chapter.id)).toBeNull();
    expect(selectNotificationIssues([found], book, chapter.id)).toHaveLength(1);
  });

  it('«Мир» не входит в шаги книги — причина неприменима', () => {
    const chapter = makeChapter({ content: words(STARTED_WORDS + 50) });
    const book = makeBook({
      chapters: [chapter],
      generationConfig: {
        steps: ['plan', 'text'],
        targetChapterCount: 1,
        pauseBetweenChapters: false,
      },
    });
    const found = issue('bible-stale');

    expect(explainIssueSuppression(found, book, chapter.id)).toBe('stage-not-reached');
    expect(selectNotificationIssues([found], book, chapter.id)).toEqual([]);
  });

  it('незнакомый код не скрывается: реестр остаётся полным', () => {
    const chapter = makeChapter({ content: words(20) });
    const book = makeBook({ chapters: [chapter] });
    const found = issue('continuity-issues', { chapterId: chapter.id });

    expect(explainIssueSuppression(found, book, chapter.id)).toBeNull();
    expect(selectNotificationIssues([found], book, chapter.id)).toHaveLength(1);
  });

  it('79 слов без прогона — недобор объёма ещё не повод для предупреждения', () => {
    const chapter = makeChapter({ content: words(79) });
    const book = makeBook({ chapters: [chapter] });
    const found = issue('chapter-out-of-range', {
      chapterId: chapter.id,
      chapterNumber: 1,
      severity: 'warning',
    });

    expect(explainIssueSuppression(found, book, chapter.id)).toBe('chapter-in-progress');
    expect(selectNotificationIssues([found], book, chapter.id)).toEqual([]);
    // В «Аналитике» причина остаётся: выборка бейджа — не реестр.
    expect(notificationIssues([found], chapter.id)).toHaveLength(1);
  });

  it('текст прогонялся — объём судим по факту, даже если он меньше коридора', () => {
    const chapter = makeChapter({ content: words(900), run: runWith(['plan', 'prose']) });
    const book = makeBook({ chapters: [chapter] });
    // Книге нужен другой коридор, чтобы 900 слов оказались недобором.
    const narrow = makeBook({
      chapters: [chapter],
      generationConfig: {
        steps: ['plan', 'text', 'world'],
        targetChapterCount: 5,
        pauseBetweenChapters: false,
        chapterWordRange: { min: 1500, max: 3000 },
      },
    });
    const found = issue('chapter-out-of-range', { chapterId: chapter.id, chapterNumber: 1 });

    expect(explainIssueSuppression(found, book, chapter.id)).toBeNull();
    expect(explainIssueSuppression(found, narrow, chapter.id)).toBeNull();
    expect(selectNotificationIssues([found], narrow, chapter.id)).toHaveLength(1);
  });

  it('перебор объёма виден всегда: 2000 слов вне коридора — предупреждение', () => {
    const chapter = makeChapter({ content: words(2000) });
    const book = makeBook({ chapters: [chapter] });
    const found = issue('chapter-out-of-range', {
      chapterId: chapter.id,
      chapterNumber: 1,
      severity: 'warning',
    });

    expect(explainIssueSuppression(found, book, chapter.id)).toBeNull();
    expect(selectNotificationIssues([found], book, chapter.id)).toHaveLength(1);
  });

  it('выборка для бейджа — подмножество реестра', () => {
    const chapter = makeChapter({ content: words(20), plan: '' });
    const book = makeBook({ chapters: [chapter] });
    const issues = [
      issue('no-brief'),
      issue('no-style'),
      issue('bible-stale'),
      issue('chapter-without-plan', { chapterId: chapter.id }),
      issue('chapter-plan-no-text', { severity: 'info' }),
    ];

    const registry = notificationIssues(issues, chapter.id);
    const badge = selectNotificationIssues(issues, book, chapter.id);
    expect(badge.length).toBeLessThanOrEqual(registry.length);
    for (const item of badge) expect(registry).toContain(item);
  });
});
