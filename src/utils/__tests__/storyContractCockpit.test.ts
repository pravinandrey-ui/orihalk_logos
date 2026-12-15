import { describe, expect, it } from 'vitest';
import { emptyEntities, makeBook, makeChapter } from '../../test/factories';
import { buildEditorialCockpit } from '../storyContractCockpit';

describe('buildEditorialCockpit', () => {
  const line = {
    id: 'pl-1',
    name: 'Тайна письма',
    description: 'Кто подделал подпись.',
    status: 'in_progress' as const,
    importance: 'main' as const,
    mustAdvance: ['герой узнаёт о подделке'],
    mustReveal: ['подпись принадлежит наставнику'],
  };

  it('строит карту актов, линий, глав и сводку проблем', () => {
    const book = makeBook({
      acts: [
        { number: 1, title: 'Завязка', fromChapter: 1, toChapter: 1 },
        { number: 2, title: 'Развязка', fromChapter: 2, toChapter: 2 },
      ],
      chapters: [
        makeChapter({
          id: 'c1',
          number: 1,
          title: 'Письмо',
          plan: 'Герой находит письмо и двигает тайну письма.',
          content: '',
          scenePlan: {
            beat: 'discovery',
            uniqueAction: 'находит письмо',
            powerShift: 'knowledge',
            time: 'ночь',
            advances: 'Тайна письма',
          },
        }),
        makeChapter({
          id: 'c2',
          number: 2,
          title: 'Развязка',
          plan: 'Герой закрывает тайну письма.',
          content: 'Иван вошёл в комнату. Он сказал правду. Она ответила.',
          scenePlan: {
            beat: 'consequence',
            uniqueAction: 'сжигает письмо',
            powerShift: 'trust',
            time: 'утро',
            resolves: 'Тайна письма',
          },
        }),
      ],
      entities: {
        ...emptyEntities(),
        plotLines: [line],
      },
    });
    const cockpit = buildEditorialCockpit(book);

    expect(cockpit.acts).toHaveLength(2);
    expect(cockpit.summary.chapters).toBe(2);
    expect(cockpit.summary.written).toBe(1);
    expect(cockpit.summary.progressPercent).toBe(50);
    expect(cockpit.summary.openLines).toBe(1);
    expect(cockpit.lines[0]).toMatchObject({
      name: 'Тайна письма',
      open: true,
      mustAdvance: ['герой узнаёт о подделке'],
      mustReveal: ['подпись принадлежит наставнику'],
      advanceChapters: [1],
      resolveChapters: [2],
      firstChapterId: 'c1',
    });
    expect(cockpit.chapters[0]).toMatchObject({ id: 'c1', actNumber: 1, beat: 'discovery' });
    expect(
      cockpit.chapters[1].issues.some(issue => issue.code === 'plotline-obligation')
    ).toBe(true);
    expect(cockpit.issues.length).toBeGreaterThan(0);
  });

  it('без карты актов строит проекцию, а пустую книгу переносит без ошибок', () => {
    const book = makeBook({
      chapters: [1, 2, 3, 4].map(number => makeChapter({ id: `c${number}`, number })),
    });
    expect(buildEditorialCockpit(book).acts.length).toBeGreaterThan(1);
    expect(buildEditorialCockpit(null)).toEqual({
      acts: [],
      chapters: [],
      lines: [],
      issues: [],
      summary: {
        chapters: 0,
        written: 0,
        progressPercent: 0,
        openLines: 0,
        criticalIssues: 0,
        warningIssues: 0,
        sceneGaps: 0,
        openComments: 0,
      },
    });
  });

  it('видит критическое противоречие канона и ставит его выше предупреждений', () => {
    const book = makeBook({
      chapters: [
        makeChapter({
          id: 'c1',
          number: 1,
          content: 'Аркадий Викторович вошёл в класс.',
        }),
      ],
      entities: {
        ...emptyEntities(),
        characters: [
          {
            id: 'char-1',
            name: 'Аркадий Сомов',
            fullName: 'Аркадий Семенович Сомов',
            patronymic: 'Семенович',
            description: '',
            status: 'active',
          },
        ],
      },
    });
    const cockpit = buildEditorialCockpit(book);
    expect(cockpit.summary.criticalIssues).toBeGreaterThan(0);
    expect(cockpit.issues[0].severity).toBe('critical');
    expect(cockpit.issues[0].code).toBe('patronymic-mismatch');
  });
});
