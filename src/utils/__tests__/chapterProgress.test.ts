import { describe, expect, it } from 'vitest';
import type { Book } from '../../types/book';
import type { PipelineStage, PipelineStageKind } from '../../types/pipeline';
import { makeBook, makeChapter, TEST_NOW } from '../../test/factories';
import { chapterProgress, countCompletedChapters, hasAnyStageMarks } from '../chapterProgress';

/**
 * «Написана» = текст **и** все этапы главы.
 *
 * Тест держит четыре состояния, из которых состоит вся разница с прежним
 * счётчиком «есть текст»: пустая глава, проза без анализа, полностью пройденная
 * глава и старая книга без провенанса вовсе.
 */

function stage(kind: PipelineStageKind, agentId: string): PipelineStage {
  return {
    id: agentId,
    agentId,
    kind,
    label: agentId,
    icon: 'pen',
    enabled: true,
    mode: 'api',
  };
}

const STAGES = [
  stage('plan', 'planner'),
  stage('prose', 'writer'),
  stage('analysis', 'critic'),
  stage('world', 'worldkeeper'),
];

function withStages(chapters = [makeChapter()]): Book {
  return makeBook({
    chapters,
    pipeline: { id: 'test-pipeline', name: 'Полный прогон', stages: STAGES },
  });
}

const TEXT = 'Маяк включился сам, хотя смотритель спал.';

describe('chapterProgress', () => {
  it('пустая глава не написана, даже когда все этапы пройдены', () => {
    const book = withStages([makeChapter({ plan: 'План.', content: '' })]);
    const progress = chapterProgress(book, book.chapters[0]);
    expect(progress.hasText).toBe(false);
    expect(progress.complete).toBe(false);
  });

  it('текст без «Мира» и анализа — ещё не написана', () => {
    // Текст новее Библии: «Мир» эту главу ещё не видел.
    const book = withStages([
      makeChapter({ plan: 'План.', content: TEXT, contentUpdatedAt: TEST_NOW + 1000 }),
    ]);
    const progress = chapterProgress(book, book.chapters[0]);
    expect(progress.hasText).toBe(true);
    expect(progress.doneStages).toBe(2);
    expect(progress.totalStages).toBe(4);
    expect(progress.complete).toBe(false);
  });

  it('закрыты все этапы — глава написана', () => {
    const chapter = makeChapter({
      plan: 'План.',
      content: TEXT,
      contentUpdatedAt: 100,
      stageMarks: { analysis: { critic: 100 } },
    });
    const book = withStages([chapter]);
    book.bibleUpdatedAt = 200;
    const progress = chapterProgress(book, chapter);
    expect(progress.doneStages).toBe(4);
    expect(progress.complete).toBe(true);
    expect(countCompletedChapters(book)).toBe(1);
  });

  it('книга без провенанса считается по тексту (мягкий фолбэк)', () => {
    const book = makeBook({ chapters: [makeChapter({ plan: '', content: TEXT })] });
    expect(hasAnyStageMarks(book)).toBe(false);
    expect(chapterProgress(book, book.chapters[0]).legacy).toBe(true);
    expect(countCompletedChapters(book)).toBe(1);
  });

  it('после первой отметки счётчик становится строгим для всей книги', () => {
    const done = makeChapter({
      number: 1,
      plan: 'План.',
      content: TEXT,
      contentUpdatedAt: 100,
      stageMarks: { analysis: { critic: 100 } },
    });
    const fresh = makeChapter({ number: 2, plan: 'План.', content: TEXT });
    const book = withStages([done, fresh]);
    book.bibleUpdatedAt = 200;
    expect(hasAnyStageMarks(book)).toBe(true);
    // Первая глава пройдена целиком, вторая — только текст.
    expect(countCompletedChapters(book)).toBe(1);
  });

  it('варианты не считаются: только основная линия', () => {
    const main = makeChapter({ number: 1, plan: '', content: TEXT });
    const branch = makeChapter({ number: 2, plan: '', content: TEXT, branchId: 'alt' });
    const book = makeBook({ chapters: [main, branch] });
    expect(countCompletedChapters(book)).toBe(1);
  });
});
