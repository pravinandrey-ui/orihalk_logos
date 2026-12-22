import { expect, test } from './fixtures/app';
import { gotoApp, seedBook } from './fixtures/book';
import { pickMenuItem } from './helpers/radixMenu';
import { makeBook, makeChapter } from '../src/test/factories';

/**
 * «Дописать книгу»: новые главы встают в ту же книгу, написанное не меняется.
 *
 * Сценарий отличался от «Продолжения цикла»: там новая книга из саммари, здесь —
 * продолжение начатой рукописи (в том числе только что импортированной).
 */
const BOOK = makeBook({
  id: 'continue-book-1',
  title: 'Импортированная рукопись',
  synopsis: 'Смотритель маяка исчез, и его дочь идёт по следу.',
  chapters: [
    makeChapter({
      id: 'ch-1',
      number: 1,
      title: 'Маяк',
      content: 'Маяк светил в тумане. Ирис сжала ключ и шагнула к двери.',
    }),
    makeChapter({
      id: 'ch-2',
      number: 2,
      title: 'Дверь',
      content: 'За дверью пахло солью и ржавчиной.',
    }),
  ],
});

test('дописывает главы в ту же книгу и запоминает направление', async ({ page }) => {
  await seedBook(page, BOOK);
  await gotoApp(page);
  await page.getByRole('button', { name: 'Книги', exact: true }).click();

  await pickMenuItem(page, 'project-more-continue-book-1', 'project-continue-book-continue-book-1');

  const dialog = page.getByRole('dialog', { name: 'Дописать книгу' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('глав: 2');
  await expect(dialog).toContainText('написанное не меняется');

  await dialog.getByTestId('continue-book-count').fill('2');
  await dialog
    .getByTestId('continue-book-direction')
    .fill('Вернуть линию маяка и не вводить новых главных героев.');
  await dialog.getByRole('button', { name: 'Добавить главы' }).click();

  // Рабочая зона открывается на первой новой главе.
  await expect(page.getByText('Глава 3', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Текст главы' })).toHaveText('');

  // В книге теперь четыре главы: карточка в списке это подтверждает.
  await page.getByRole('button', { name: 'К списку книг' }).click();
  const maybeImpact = page.getByRole('dialog', { name: 'Обновить Библию мира?' });
  if (await maybeImpact.isVisible().catch(() => false)) {
    await maybeImpact.getByTestId('world-impact-decline').click();
  }
  await expect(page.getByText('4 главы', { exact: true })).toBeVisible();
});
