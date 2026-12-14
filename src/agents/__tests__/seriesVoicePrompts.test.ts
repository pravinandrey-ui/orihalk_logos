import { describe, expect, it } from 'vitest';
import { makeBook, makeChapter } from '../../test/factories';
import {
  buildCharacterVoicesBlock,
  buildDialogueBlock,
  buildWriterContinuationPrompt,
  buildWriterUserPrompt,
} from '../runner/promptBuilders';

const book = makeBook({
  title: 'Серия',
  genre: 'Научная фантастика',
  chapters: [
    makeChapter({ id: 'ch-1', number: 1, title: 'Смена', plan: 'Громов в бункере.' }),
    makeChapter({ id: 'ch-2', number: 2, title: 'Разговор', plan: 'Громов и Берия.' }),
  ],
  entities: {
    characters: [
      {
        id: 'char-1',
        name: 'Виктор Громов',
        description: 'Инженер.',
        status: 'active',
        voice: 'Говорит техническими фразами и обрывает себя.',
        canonFacts: ['Не пьёт кофе после полуночи'],
      },
    ],
    locations: [],
    items: [],
    plotLines: [],
  },
});

describe('voice and dialogue prompts', () => {
  it('добавляет голоса, диалог и сцену в промпт писателя', () => {
    const prompt = buildWriterUserPrompt(book, 2, 'Громов и Берия.');
    expect(prompt).toContain('[ГОЛОСА ПЕРСОНАЖЕЙ]');
    expect(prompt).toContain('Говорит техническими фразами');
    expect(prompt).toContain('[ДИАЛОГ]');
    expect(prompt).toContain('[СЦЕНА]');
    expect(prompt).toContain('не выравнивай всех');
  });

  it('пустая Библия не оставляет пустого блока голосов', () => {
    expect(buildCharacterVoicesBlock(makeBook())).toBe('');
    expect(buildDialogueBlock()).toContain('длинные');
  });

  it('для персонажа без voice требует придумать голос', () => {
    const bookWithoutVoice = makeBook({
      entities: {
        characters: [
          { id: 'c1', name: 'Временный', description: 'Курьер.', status: 'active' },
        ],
        locations: [],
        items: [],
        plotLines: [],
      },
    });
    const block = buildCharacterVoicesBlock(bookWithoutVoice);
    expect(block).toContain('Без готового голоса');
    expect(block).toContain('Временный');
  });

  it('дозапрос несёт хвост текста и требование продолжения', () => {
    const prompt = buildWriterContinuationPrompt(book, 2, 'План', 'Уже написанный хвост.');
    expect(prompt).toContain('Уже написанный хвост.');
    expect(prompt).toContain('700–900 слов');
    expect(prompt).toContain('[ГОЛОСА ПЕРСОНАЖЕЙ]');
  });
});
