import { describe, expect, it } from 'vitest';
import { makeBook, makeChapter } from '../../test/factories';
import { buildIllustrationPrompt, listImageSubjects } from '../imageStudio';

const book = makeBook({
  title: 'Цифровое политбюро',
  genre: 'Научная фантастика',
  chapters: [makeChapter({ id: 'ch-1', number: 1, title: 'Запуск', plan: 'Громов включает модель.' })],
  entities: {
    characters: [
      {
        id: 'char-1',
        name: 'Виктор Громов',
        description: 'Инженер, создатель проекта.',
        status: 'active',
        canonFacts: ['Не пьёт кофе после полуночи'],
      },
    ],
    locations: [
      { id: 'loc-1', name: 'Бункер', description: 'Зал с саркофагом.', status: 'active' },
    ],
    items: [{ id: 'item-1', name: 'Пропуск', description: 'Карточка доступа.', status: 'active' }],
    plotLines: [],
  },
});

describe('imageStudio', () => {
  it('собирает субъекты глав и сущностей', () => {
    const subjects = listImageSubjects(book);
    expect(subjects.map(item => item.name)).toEqual(
      expect.arrayContaining(['Глава 1. Запуск', 'Виктор Громов', 'Бункер', 'Пропуск'])
    );
  });

  it('строит промпт по жанру, субъекту и канону', () => {
    const subject = listImageSubjects(book).find(item => item.name === 'Виктор Громов');
    expect(subject).toBeDefined();
    const prompt = buildIllustrationPrompt(book, subject!);
    expect(prompt.prompt).toContain('Научная фантастика');
    expect(prompt.prompt).toContain('Виктор Громов');
    expect(prompt.prompt).toContain('Не пьёт кофе после полуночи');
    expect(prompt.negativePrompt).toContain('watermark');
  });

  it('для главы берёт план как бриф', () => {
    const subject = listImageSubjects(book).find(item => item.kind === 'chapter');
    const prompt = buildIllustrationPrompt(book, subject!);
    expect(prompt.prompt).toContain('Громов включает модель');
  });
});
