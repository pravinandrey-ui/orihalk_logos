import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { openContextSection } from './fixtures/contextPanel';

/**
 * «Тихий интерфейс»: два правила, которые легко потерять при доработках.
 *
 * 1. Счётчик распознавания замысла показывается только когда чего-то не хватает.
 *    Полностью распознанный замысел — спокойная строка без «11 из 11»: цифра,
 *    которая всегда равна максимуму, ничего не сообщает.
 * 2. Шеврон разворачиваемого раздела — всегда последний элемент справа, после
 *    кнопок действий: раскрытие не «уезжает» в середину шапки.
 */

const COMPLETE_BRIEF = {
  conflict: 'Смотритель против собственного страха высоты.',
  mechanism: 'Свет маяка показывает чужую память.',
  rules: 'Нельзя смотреть в луч дважды.',
  cost: 'Каждый взгляд забирает год жизни.',
  game: 'Смотрители торгуются годами за доступ к лучу.',
  arc: 'От бегства к принятию: герой остаётся на маяке.',
  finale: 'Свет возвращается, но уже как выбор героя.',
  turningPoints: ['Погасший маяк', 'Шторм', 'Письмо брата'],
  hooks: ['Ночной стук в дверь', 'Соль на подоконнике'],
  characters: ['Смотритель Илья', 'Брат Пётр'],
  locations: ['Маяк', 'Причал', 'Соляной склад'],
};

const BOOK: BookFixture = {
  id: 'quiet-ui-book',
  title: 'Тихий маяк',
  genre: 'Мистика',
  synopsis: 'Повесть о смотрителе, который боится высоты.',
  creativeBrief: COMPLETE_BRIEF,
  chapters: [
    {
      id: 'quiet-ui-ch-1',
      number: 1,
      title: 'Ночная смена',
      plan: 'Смотритель поднимается на маяк.',
      content: 'Маяк включился сам, хотя смотритель спал.',
    },
  ],
};

test('полностью распознанный замысел не хвалит себя счётчиком «11 из 11»', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await openContextSection(page, /Замысел/);

  const brief = page.getByTestId('context-brief-body');
  await expect(brief).toBeVisible();
  await expect(brief).not.toContainText('из 11');
  // Никакого «11 из 11» в самой карточке замысла — только спокойная строка.
  await expect(page.getByTestId('creative-brief-missing')).toHaveCount(0);
});
