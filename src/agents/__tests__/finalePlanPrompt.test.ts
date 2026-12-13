import { describe, it, expect } from 'vitest';
import { Book } from '../../types/book';
import { PlotLine } from '../../types/entities';
import { FinalePlanResult } from '../../types/finale';
import { makeBook, makeChapter } from '../../test/factories/book';
import {
  buildContinuityCheckerUserPrompt,
  buildOutlinerUserPrompt,
  buildReviserUserPrompt,
  buildWriterUserPrompt,
} from '../runner/promptBuilders';
import { BLOCK_MARKERS } from '../runner/stageContracts';

function plotLine(name: string, status: PlotLine['status'] = 'in_progress'): PlotLine {
  return {
    id: `plot-${name}`,
    name,
    description: `Суть линии «${name}».`,
    status,
    importance: 'main',
    canonFacts: [],
    details: '',
  };
}

/** План завершения: глава 3 закрывает главный конфликт. */
function lastPlan(): FinalePlanResult {
  return {
    mode: 'closed',
    completeness: 30,
    verdict: 'Линии открыты.',
    suggestions: [],
    threads: [],
    chapters: [
      {
        number: 3,
        title: 'Развязка',
        plan: 'Герой отдаёт артефакт и снимает конфликт.',
        closes: ['Главный конфликт'],
        kind: 'new',
      },
    ],
    chapterCountDelta: 1,
  };
}

function bookWithPlan(): Book {
  return makeBook({
    generationConfig: { targetChapterCount: 5 } as Book['generationConfig'],
    chapters: [
      makeChapter({ id: 'c1', number: 1, content: 'Первая глава.' }),
      makeChapter({ id: 'c2', number: 2, content: 'Вторая глава.' }),
      makeChapter({ id: 'c3', number: 3, content: '', plan: 'Герой отдаёт артефакт.' }),
    ],
    entities: {
      characters: [],
      locations: [],
      items: [],
      plotLines: [plotLine('Главный конфликт')],
    },
    finaleConfig: { mode: 'closed', lastPlan: lastPlan() },
  });
}

describe('план завершения в промптах главы', () => {
  it('Writer получает обязательство закрыть линию и суть закрытия', () => {
    const prompt = buildWriterUserPrompt(bookWithPlan(), 3, 'Герой отдаёт артефакт.');

    expect(prompt).toContain('[ДВИЖЕНИЕ К ФИНАЛУ]');
    expect(prompt).toContain('[ПЛАН ЗАВЕРШЕНИЯ]');
    expect(prompt).toContain('Эта глава должна закрыть линии: «Главный конфликт»');
    expect(prompt).toContain('Герой отдаёт артефакт и снимает конфликт.');
    expect(BLOCK_MARKERS.finalePlan?.test(prompt)).toBe(true);
  });

  it('Outliner обязан сохранить назначение главы из плана', () => {
    const prompt = buildOutlinerUserPrompt(bookWithPlan(), 3);

    expect(prompt).toContain('[ПЛАН ЗАВЕРШЕНИЯ]');
    expect(prompt).toContain('Сохрани назначение главы из [ПЛАН ЗАВЕРШЕНИЯ]');
  });

  it('без вшитого плана блок не появляется и промпт не пухнет', () => {
    const book = makeBook({
      chapters: [makeChapter({ id: 'c1', number: 1, content: 'Текст.' })],
      entities: { characters: [], locations: [], items: [], plotLines: [plotLine('Арка')] },
    });

    const prompt = buildWriterUserPrompt(book, 1, 'План.');
    expect(prompt).not.toContain('[ПЛАН ЗАВЕРШЕНИЯ]');
    expect(prompt).toContain('[ДВИЖЕНИЕ К ФИНАЛУ]');
  });
});

/**
 * P2: контур финала. План завершения — обязательство книги, а не только текст
 * писателя: непрерывность сверяет по нему состоявшиеся закрытия, а ревизия не
 * снимает назначенное. Без этих блоков финализатор планирует, но никто не
 * контролирует.
 */
describe('план завершения у непрерывности и ревизии', () => {
  it('непрерывность видит назначение закрытий', () => {
    const prompt = buildContinuityCheckerUserPrompt(bookWithPlan(), 'Текст главы 3.', 3);

    expect(prompt).toContain('[ПЛАН ЗАВЕРШЕНИЯ]');
    expect(prompt).toContain('Эта глава должна закрыть линии: «Главный конфликт»');
  });

  it('ревизия видит то же обязательство', () => {
    const prompt = buildReviserUserPrompt('Текст главы 3.', 'Паспорт', bookWithPlan(), 3);

    expect(prompt).toContain('[ПЛАН ЗАВЕРШЕНИЯ]');
    // План главы выше плана завершения: сначала «что глава делает», потом
    // «что она обязана закрыть».
    expect(prompt.indexOf('[ПЛАН ГЛАВЫ]')).toBeLessThan(
      prompt.indexOf('[ПЛАН ЗАВЕРШЕНИЯ]')
    );
  });

  it('без вшитого плана блока нет — промпт не обрастает пустым заголовком', () => {
    const book = makeBook({
      chapters: [makeChapter({ id: 'c1', number: 1, content: 'Текст.' })],
      entities: { characters: [], locations: [], items: [], plotLines: [plotLine('Арка')] },
    });

    expect(buildContinuityCheckerUserPrompt(book, 'Текст.', 1)).not.toContain('[ПЛАН ЗАВЕРШЕНИЯ]');
    expect(buildReviserUserPrompt('Текст.', 'Паспорт', book, 1)).not.toContain('[ПЛАН ЗАВЕРШЕНИЯ]');
  });
});
