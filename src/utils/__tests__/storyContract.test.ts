import { describe, expect, it } from 'vitest';
import { makeBook, makeChapter } from '../../test/factories';
import {
  deriveDefaultActs,
  normalizeBookActs,
  normalizeObligations,
  obligationMentioned,
  resolveBookActs,
  splitSceneList,
  textMentionsPlotLine,
  validateBookActs,
} from '../storyContract';

describe('карта актов', () => {
  it('нормализует ответ архитектора, отбрасывает пересечения и выравнивает границы', () => {
    const acts = normalizeBookActs(
      [
        { number: 1, title: 'Завязка', fromChapter: 1, toChapter: 3, purpose: 'старт' },
        { number: 2, title: 'Пересечение', fromChapter: 3, toChapter: 6 },
        { number: 3, title: 'Финал', fromChapter: 4, toChapter: 99 },
      ],
      10
    );
    expect(acts).toEqual([
      { number: 1, title: 'Завязка', fromChapter: 1, toChapter: 3, purpose: 'старт' },
      { number: 2, title: 'Финал', fromChapter: 4, toChapter: 10 },
    ]);
  });

  it('принимает объект с полем acts и мусор превращает в пустую карту', () => {
    expect(
      normalizeBookActs({ acts: [{ title: 'Один', from: 1, to: 2 }] }, 2)
    ).toEqual([{ number: 1, title: 'Один', fromChapter: 1, toChapter: 2 }]);
    expect(normalizeBookActs('не массив', 5)).toEqual([]);
    expect(normalizeBookActs([{ title: 'Без глав' }], 5)).toEqual([]);
  });

  it('валидация ловит пересечения, выход за пределы и обратный диапазон', () => {
    const issues = validateBookActs(
      [
        { number: 1, title: 'Первый', fromChapter: 1, toChapter: 4 },
        { number: 2, title: 'Второй', fromChapter: 4, toChapter: 12 },
        { number: 3, title: 'Третий', fromChapter: 8, toChapter: 7 },
      ],
      10
    );
    expect(issues.map(issue => issue.code)).toEqual(
      expect.arrayContaining(['overlap', 'out-of-range', 'bad-range'])
    );
  });

  it('проекция по умолчанию покрывает все главы без пробелов', () => {
    for (const count of [0, 1, 2, 5, 10, 100]) {
      const acts = deriveDefaultActs(count);
      if (count === 0) {
        expect(acts).toEqual([]);
        continue;
      }
      expect(acts[0].fromChapter).toBe(1);
      expect(acts.at(-1)?.toChapter).toBe(count);
      for (let index = 1; index < acts.length; index += 1) {
        expect(acts[index].fromChapter).toBe(acts[index - 1].toChapter + 1);
      }
    }
  });

  it('явная карта актов важнее проекции, а старая книга получает проекцию', () => {
    const explicit = makeBook({
      chapters: [makeChapter({ number: 1 }), makeChapter({ number: 2 })],
      acts: [{ number: 1, title: 'Единственный акт', fromChapter: 1, toChapter: 2 }],
    });
    expect(resolveBookActs(explicit)[0].title).toBe('Единственный акт');
    const old = makeBook({
      chapters: [1, 2, 3, 4].map(number => makeChapter({ number })),
    });
    expect(resolveBookActs(old).length).toBeGreaterThan(1);
    expect(resolveBookActs(old).at(-1)?.toChapter).toBe(4);
  });
});

describe('обязательства линий и поля сцены', () => {
  it('нормализует списки обязательств и дедуплицирует', () => {
    expect(normalizeObligations(['Раскрыть печать', ' раскрыть   печать ', '', 'Шаг'])).toEqual([
      'Раскрыть печать',
      'Шаг',
    ]);
    expect(normalizeObligations('одно, два; три')).toEqual(['одно', 'два', 'три']);
  });

  it('разбирает списки карточки сцены и ищет линии по псевдонимам', () => {
    expect(splitSceneList('письмо, печать; архив\nсвидетель')).toEqual([
      'письмо',
      'печать',
      'архив',
      'свидетель',
    ]);
    const line = {
      id: 'pl',
      name: 'Тайна письма',
      description: '',
      status: 'in_progress' as const,
      aliases: ['Письмо без адреса'],
    };
    expect(textMentionsPlotLine('закрывает письмо без адреса', line)).toBe(true);
    expect(textMentionsPlotLine('совсем другая линия', line)).toBe(false);
  });

  it('проверка обязательства опирается на значимые слова, а не на точную фразу', () => {
    expect(obligationMentioned('печать поддельная', 'Герой понимает, что печать поддельная.')).toBe(true);
    expect(obligationMentioned('печать поддельная', 'Герой идёт в архив.')).toBe(false);
  });
});
