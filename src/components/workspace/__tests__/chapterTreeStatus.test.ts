import { describe, expect, it } from 'vitest';
import type { Pipeline, PipelineStage } from '../../../types/pipeline';
import { makeBook, makeChapter } from '../../../test/factories/book';
import { getChapterStatus, statusHint } from '../chapterTreeStatusUtils';

/**
 * Статус главы в дереве — два разных критерия для двух режимов.
 *
 * В обычном контуре «Готово» — это провенанс Библии (`isChapterActualized`): пока
 * «Мир» не зафиксировал вклад главы, этап не закрыт. В контуре «Я пишу сам» текст
 * пишет автор, «Мир» — помощник, которого зовут по решению автора, поэтому статус
 * считает текст, а отставшая Библия едет отдельной отметкой `worldPending`.
 * Раньше правило было одно на оба режима, и каждая написанная глава ручного
 * контура висела «В процессе» вечной задачей.
 */

const stage = (
  id: string,
  agentId: string,
  kind: PipelineStage['kind'],
  label: string,
  icon: PipelineStage['icon']
): PipelineStage => ({ id, agentId, kind, label, icon, enabled: true });

/** Контур помощников: этапа прозы нет вовсе (это и делает книгу «ручной»). */
const ASSIST_PIPELINE: Pipeline = {
  id: 'assist-test',
  name: 'Я пишу сам',
  stages: [
    stage('plan', 'outliner', 'plan', 'План', 'plan'),
    stage('world', 'entityExtractor', 'world', 'Мир', 'globe'),
  ],
};

/** Обычный контур: проза есть, значит режим не ручной. */
const PROSE_PIPELINE: Pipeline = {
  id: 'prose-test',
  name: 'План и текст',
  stages: [
    stage('plan', 'outliner', 'plan', 'План', 'plan'),
    stage('text', 'writer', 'prose', 'Текст', 'pen'),
    stage('world', 'entityExtractor', 'world', 'Мир', 'globe'),
  ],
};

/** Глава с текстом, которого Библия ещё не видела: текст новее обновления. */
const staleChapter = () =>
  makeChapter({ id: 'ch-1', number: 1, content: 'Тихий вечер в порту.', contentUpdatedAt: 2_000 });

describe('getChapterStatus', () => {
  it('в контуре «Я пишу сам» текст — это «Готово», а мир едет отдельной отметкой', () => {
    const book = makeBook({
      pipeline: ASSIST_PIPELINE,
      chapters: [staleChapter()],
      bibleUpdatedAt: 1_000,
    });

    expect(getChapterStatus(book.chapters[0], book)).toEqual({
      status: 'done',
      worldPending: true,
    });
  });

  it('в контуре «Я пишу сам» учтённый мир снимает отметку, статус не меняется', () => {
    const book = makeBook({
      pipeline: ASSIST_PIPELINE,
      chapters: [staleChapter()],
      bibleUpdatedAt: 3_000,
    });

    expect(getChapterStatus(book.chapters[0], book)).toEqual({
      status: 'done',
      worldPending: false,
    });
  });

  it('в обычном контуре незакрытый «Мир» — это статус, а не отметка', () => {
    const book = makeBook({
      pipeline: PROSE_PIPELINE,
      chapters: [staleChapter()],
      bibleUpdatedAt: 1_000,
    });

    expect(getChapterStatus(book.chapters[0], book)).toEqual({
      status: 'in_progress',
      worldPending: false,
    });
  });

  it('глава без текста — «Черновик» в любом контуре', () => {
    const assist = makeBook({
      pipeline: ASSIST_PIPELINE,
      chapters: [makeChapter({ id: 'ch-empty', number: 1, content: '   ' })],
    });
    const prose = makeBook({
      pipeline: PROSE_PIPELINE,
      chapters: [makeChapter({ id: 'ch-empty-2', number: 1, content: '' })],
    });

    expect(getChapterStatus(assist.chapters[0], assist)).toEqual({
      status: 'draft',
      worldPending: false,
    });
    expect(getChapterStatus(prose.chapters[0], prose)).toEqual({
      status: 'draft',
      worldPending: false,
    });
  });
});

/**
 * Подсказка статуса не спорит сама с собой: «Готово» в ручном контуре не может
 * утверждать, что вклад главы зафиксирован в Библии, — рядом стоит отметка
 * «мир не обновлён». Одна константа на оба случая как раз это и делала.
 */
describe('statusHint', () => {
  it('«Готово» без отметки говорит об учтённом вкладе', () => {
    expect(statusHint('done')).toBe('Текст написан, вклад главы учтён в Библии');
  });

  it('«Готово» с отметкой называет следующий шаг и не обещает учтённого', () => {
    const hint = statusHint('done', true);

    expect(hint).toContain('Мир по этой главе не обновлён');
    expect(hint).not.toContain('учтён в Библии');
  });
});
