import { describe, it, expect, beforeEach } from 'vitest';
import {
  buildExternalStagePrompt,
  buildOutlinerUserPrompt,
  buildWriterUserPrompt,
} from '../runner';
import type { Book, Chapter } from '../../types/book';
import { PlotLine } from '../../types/entities';
import { stubWebStorage } from '../../test/helpers/storage';
import { makeStage } from '../../test/factories';

beforeEach(() => {
  stubWebStorage();
});

/** Книга из 12 целевых глав, где первые 8 уже написаны. */
function makeBook(): Book {
  const chapter = (number: number, written: boolean): Chapter => ({
    id: `c${number}`,
    number,
    title: `Глава ${number}`,
    plan: written ? `План главы ${number}` : '',
    content: written ? `Текст главы ${number}` : '',
    entitiesChanged: [],
    contentHistory: [],
    wordCount: written ? 900 : 0,
  });

  return {
    id: 'book-1',
    title: 'Пепел и сталь',
    genre: 'Фэнтези',
    synopsis: 'Герои ищут утраченный город.',
    entities: {
      characters: [],
      locations: [],
      items: [],
      plotLines: [
        {
          id: 'plot-main',
          name: 'Главный конфликт',
          description: 'Противостояние с культом.',
          status: 'in_progress',
          arc: '',
          importance: 'main',
          canonFacts: [],
          details: [],
        } as unknown as PlotLine,
      ],
    },
    chapters: Array.from({ length: 12 }, (_, i) => chapter(i + 1, i < 8)),
    createdAt: 0,
    updatedAt: 0,
    generationConfig: {
      steps: ['plan', 'text', 'world'],
      targetChapterCount: 12,
      pauseBetweenChapters: true,
    },
  } as unknown as Book;
}

describe('блок «Движение к финалу» в user-промптах', () => {
  it('писатель знает остаток до финала и открытые основные линии', () => {
    const prompt = buildWriterUserPrompt(makeBook(), 9, 'План девятой главы');

    expect(prompt).toContain('[ДВИЖЕНИЕ К ФИНАЛУ]');
    expect(prompt).toContain('до финала осталось 4 главы');
    expect(prompt).toContain('«Главный конфликт»');
  });

  it('архитектор получает тот же блок', () => {
    const prompt = buildOutlinerUserPrompt(makeBook(), 9);

    expect(prompt).toContain('[ДВИЖЕНИЕ К ФИНАЛУ]');
    expect(prompt).toContain('до финала осталось 4 главы');
  });

  it('финальная глава помечена как развязка', () => {
    const prompt = buildWriterUserPrompt(makeBook(), 12, 'План финала');

    expect(prompt).toContain('финальная глава книги');
  });

  it('внешний контур получает тот же блок (единый источник промпта)', () => {
    const book = makeBook();
    const stage = makeStage({ id: 'text', agentId: 'writer', kind: 'prose', label: 'Текст' });

    const external = buildExternalStagePrompt(book, stage, 9);
    expect(external.userPrompt).toContain('[ДВИЖЕНИЕ К ФИНАЛУ]');
    expect(external.userPrompt).toContain('до финала осталось 4 главы');
  });
});
