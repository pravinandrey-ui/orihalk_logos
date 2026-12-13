import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AuthorStyleProfile } from '../../../../data/schemas';
import { StyleProfileView } from '../StyleProfileView';

/**
 * Markup-контракт панели стиля: **ни один факт не печатается дважды**.
 *
 * Жалоба была ровно про это: шесть операторов и жанры шли списком `DetailFields`
 * и тут же повторялись операторами с жанровыми группами. Теперь обе части — один
 * список пар «метка → значение» (`ui/detailFields.tsx`), и тест держит разметку, а
 * не классы: каждая подпись оператора, «Основной» и «Избегать» встречаются ровно
 * один раз. Без jsdom — `renderToStaticMarkup`, как в
 * `components/__tests__/chromeTokens.test.ts`.
 */

const PROFILE: AuthorStyleProfile = {
  rank: 1,
  name: 'Уильям Шекспир',
  genres: { primary: 'Трагедия', market: ['Драма'], techniques: ['Ирония'] },
  style: {
    syntax: 'Длинный период с вставными конструкциями',
    lexicon: 'Высокая лексика с просторечными вкраплениями',
    metaphor: 'Развёрнутые метафоры на античный сюжет',
    tempo: 'средний',
    pov: 'Третье лицо с всеведением',
    tonality: 'Напряжённая торжественность',
    quoteSource: 'paraphrase',
    sampleQuote: 'Быть или не быть — вот в чём вопрос.',
    antiPatterns: ['пафос ради пафоса', 'случайные детали'],
  },
  notable_works: ['Гамлет', 'Король Лир'],
};

/** Сколько раз подпись встречается в разметке как текст элемента. */
function countLabel(markup: string, label: string): number {
  return markup.split(`>${label}<`).length - 1;
}

describe('StyleProfileView', () => {
  const markup = renderToStaticMarkup(<StyleProfileView profile={PROFILE} />);

  it('печатает каждый оператор ровно один раз', () => {
    for (const label of ['Синтаксис', 'Лексика', 'Метафорика', 'Темп', 'Точка зрения', 'Тональность']) {
      expect(countLabel(markup, label), `подпись «${label}» продублирована`).toBe(1);
    }
  });

  it('печатает «Основной» ровно один раз — жанр живёт только в группах', () => {
    expect(countLabel(markup, 'Основной')).toBe(1);
    expect(markup).not.toContain('>Жанры<');
  });

  it('печатает «Избегать» и произведения ровно один раз', () => {
    expect(countLabel(markup, 'Избегать')).toBe(1);
    expect(countLabel(markup, 'Произведения')).toBe(1);
    expect(markup).toContain('пафос ради пафоса');
  });

  it('образец стиля — один, в кавычках и с именем поля по источнику', () => {
    expect(countLabel(markup, 'Пример фраз')).toBe(1);
    expect(markup).toContain('«Быть или не быть — вот в чём вопрос.»');
  });

  it('операторы идут строками панели, а не таблицей в рамке с зеброй', () => {
    // Пара «чипы жанров + операторная таблица» читалась двумя языками в одной
    // области; табличного шелла (зебра `bg-zinc-50/70`) больше нет.
    expect(markup).not.toContain('bg-zinc-50');
    expect(markup).not.toContain('overflow-hidden');
  });

  it('в режиме compact жанры обрезаны, а операторы на месте', () => {
    const compact = renderToStaticMarkup(<StyleProfileView profile={PROFILE} compactGenres />);
    expect(countLabel(compact, 'Основной')).toBe(1);
    expect(countLabel(compact, 'Тональность')).toBe(1);
  });
});
