import { describe, it, expect } from 'vitest';
import { buildOutlinerUserPrompt } from '../runner/promptBuilders';
import { BLOCK_MARKERS } from '../runner/stageContracts';
import { makeBook, makeChapter } from '../../test/factories';

/**
 * Блок `[ИДЕИ В РАБОТУ (из главы N)]` в user-промпте планировщика.
 *
 * Идеи живут в главе-источнике (`Chapter.ideasInWork`), а блок в промпте —
 * производная от поля: этап «План» перезаписывает `chapter.plan` ответом модели,
 * поэтому дописанный в план блок исчез бы. Маркер контракта обязан совпадать с
 * текстом блока — иначе паритет каналов (API, внешний чат, оценка стоимости)
 * проверял бы не то, что реально видит модель.
 */
describe('buildOutlinerUserPrompt: идеи в работу', () => {
  const book = makeBook({
    chapters: [
      makeChapter({
        id: 'c1',
        number: 1,
        content: 'Маяк погас.',
        continuationSuggestions: ['Осмотреть подвал', 'Найти дневник'],
        ideasInWork: ['Осмотреть подвал'],
      }),
      makeChapter({ id: 'c2', number: 2, plan: '' }),
    ],
  });

  it('вставляет блок с идеями главы-источника', () => {
    const prompt = buildOutlinerUserPrompt(book, 2);

    expect(prompt).toContain('[ИДЕИ В РАБОТУ (из главы 1)]');
    expect(prompt).toContain('1. Осмотреть подвал');
    // В работу взята одна идея — вторая в промпте не появляется.
    expect(prompt).not.toContain('Найти дневник');
    // Блок стоит до текущей задачи, а не после неё.
    expect(prompt.indexOf('[ИДЕИ В РАБОТУ')).toBeLessThan(prompt.indexOf('[ТЕКУЩАЯ ЗАДАЧА]'));
    // Маркер контракта описывает тот же блок, что видит модель.
    expect(BLOCK_MARKERS.ideasInWork?.test(prompt)).toBe(true);
  });

  it('без выбранных идей блок не появляется', () => {
    const empty = makeBook({
      chapters: [
        makeChapter({ id: 'c1', number: 1, continuationSuggestions: ['Осмотреть подвал'] }),
        makeChapter({ id: 'c2', number: 2 }),
      ],
    });

    expect(buildOutlinerUserPrompt(empty, 2)).not.toContain('[ИДЕИ В РАБОТУ');
  });

  it('в сборнике идеи соседнего рассказа не подмешиваются', () => {
    const collection = makeBook({
      kind: 'collection',
      stories: [
        { id: 'story-a', title: 'Первый рассказ' },
        { id: 'story-b', title: 'Второй рассказ' },
      ],
      chapters: [
        makeChapter({ id: 'a1', number: 1, storyId: 'story-a', ideasInWork: ['Чужая линия'] }),
        makeChapter({ id: 'b1', number: 2, storyId: 'story-b' }),
      ],
    });

    expect(buildOutlinerUserPrompt(collection, 2)).not.toContain('[ИДЕИ В РАБОТУ');
  });
});
