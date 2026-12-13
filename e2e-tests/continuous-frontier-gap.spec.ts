import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * «Продолжить» закрывает «дырку» в середине книги.
 *
 * Фронтир — **первая** глава без текста, а не «последняя написанная + 1». Раньше
 * на книге «1 и 3 написаны, 2 пустая» прогон стартовал с главы 4: пустая глава 2
 * не была бы написана никогда. Теперь старт — глава 2, а о пересборке плана
 * написанной главы 3 мастер говорит до запуска: текст останется, план — нет.
 */
const BOOK: BookFixture = {
  id: 'frontier-gap-book',
  title: 'Дырка в середине',
  genre: 'Фэнтези',
  synopsis: 'Главы 1 и 3 написаны, глава 2 осталась пустой.',
  targetChapterCount: 5,
  chapters: [
    {
      id: 'gap-ch-1',
      number: 1,
      title: 'Начало',
      plan: 'Герой выходит из дома.',
      content: 'Утро началось с дождя и чужого письма.',
    },
    { id: 'gap-ch-2', number: 2, title: 'Пауза', plan: '' },
    {
      id: 'gap-ch-3',
      number: 3,
      title: 'Продолжение',
      plan: 'Герой идёт в лес.',
      content: 'Лес встретил его тишиной и запахом гари.',
    },
  ],
};

test('прогон начинается с первой главы без текста и предупреждает о пересборке', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByRole('button', { name: 'Непрерывная генерация' }).click();
  const dialog = page.getByRole('dialog', { name: 'Непрерывная генерация книги' });

  // Дырка закрывается: старт — глава 2, а не 4 (что дал бы «max + 1»).
  await expect(dialog.getByLabel('Начать с главы')).toHaveValue('2');

  // Подсказка честная с обеих сторон: глава 2 пустая (не «уже написана»), а
  // план написанной главы 3 будет пересобран.
  await expect(dialog.getByTestId('generation-start-hint')).toContainText('первой без текста');
  await expect(dialog.getByTestId('generation-start-hint')).toContainText('план глав 3');
  await expect(dialog.getByTestId('generation-start-warning')).toHaveCount(0);

  // Подтверждение пересборки называет ровно ту главу, которую прогон затронет.
  await dialog.getByRole('button', { name: 'Запустить', exact: true }).click();
  const replan = page.getByRole('dialog', { name: /Пересобрать план/ });
  await expect(replan).toBeVisible();
  await expect(replan.getByTestId('chapter-replan-list')).toContainText('Продолжение');

  // Отказ возвращает в мастер: ничего не запущено.
  await replan.getByRole('button', { name: 'Отмена' }).click();
  await expect(replan).toHaveCount(0);
  await expect(dialog).toBeVisible();
});
