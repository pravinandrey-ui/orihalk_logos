import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { EditorialCockpitCard } from '../EditorialCockpitCard';
import { emptyEntities, makeBook, makeChapter } from '../../../test/factories';

describe('EditorialCockpitCard', () => {
  it('показывает карту актов, линии с обязательствами и переход к главе', () => {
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
          plan: 'Находит письмо и двигает тайну письма.',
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
          plan: 'Закрывает тайну письма.',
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
        plotLines: [
          {
            id: 'pl-1',
            name: 'Тайна письма',
            description: '',
            status: 'in_progress',
            mustReveal: ['подпись принадлежит наставнику'],
          },
        ],
      },
    });
    const markup = renderToStaticMarkup(<EditorialCockpitCard book={book} />);

    expect(markup).toContain('data-testid="analytics-editorial-cockpit"');
    expect(markup).toContain('Редакторский пульт');
    expect(markup).toContain('Карта актов');
    expect(markup).toContain('Акт 1. Завязка');
    expect(markup).toContain('Карта сюжетных линий');
    expect(markup).toContain('Тайна письма');
    expect(markup).toContain('подпись принадлежит наставнику');
    expect(markup).toContain('Открыть главу');
    expect(markup).toContain('data-testid="editorial-chapter-open-2"');
  });

  it('на пустой книге честно объясняет, что пока нечего показать', () => {
    const markup = renderToStaticMarkup(<EditorialCockpitCard book={makeBook({ chapters: [] })} />);
    expect(markup).toContain('карта актов появится');
    expect(markup).toContain('Сюжетные линии ещё не заведены');
  });
});
