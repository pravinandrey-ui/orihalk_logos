import { expect, test } from './fixtures/app';
import { gotoApp, seedBook } from './fixtures/book';
import { openRadixMenu } from './helpers/radixMenu';
import { makeBook, makeChapter } from '../src/test/factories';

/**
 * «Превратить в серию»: оригинал остаётся, рядом появляются книги по плану.
 *
 * Внешний канал — не упрощение теста: режим и задуман как «промпт в чат →
 * JSON обратно», без обязательного ключа API. Здесь проверяется весь видимый
 * путь: меню карточки, разбор ответа, превью и создание томов.
 */
const SOURCE = makeBook({
  id: 'series-source-book',
  title: 'Цифровое политбюро',
  genre: 'Научная фантастика',
  synopsis: 'Цифровой Сталин и Берия перестраивают страну.',
  chapters: [
    makeChapter({ id: 'series-ch-1', number: 1, title: 'Пробуждение', content: 'Бункер.' }),
    makeChapter({ id: 'series-ch-2', number: 2, title: 'Совещание', content: 'Первый указ.' }),
  ],
});

const PLAN = {
  seriesTitle: 'Цифровое политбюро: цикл',
  volumes: [
    {
      title: 'Том первый: Пробуждение',
      synopsis: 'Первый том серии.',
      chapters: [
        { title: 'Бункер', plan: 'Громов запускает проект.' },
        { title: 'Голос', plan: 'Сталин говорит первым.' },
      ],
    },
    {
      title: 'Том второй: Созидание',
      synopsis: 'Второй том серии.',
      chapters: [
        { title: 'Реформы', plan: 'Первый указ.' },
        { title: 'Сопротивление', plan: 'Элиты отвечают.' },
      ],
    },
    {
      title: 'Том третий: Наследие',
      synopsis: 'Третий том серии.',
      chapters: [
        { title: 'Вечность', plan: 'Совет бессмертных.' },
        { title: 'Рассвет', plan: 'Финальный выбор.' },
      ],
    },
  ],
};

test('превращает книгу в серию по JSON из чата и не трогает оригинал', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await seedBook(page, SOURCE);
  await gotoApp(page);
  await page.getByRole('button', { name: 'Книги', exact: true }).click();

  const menu = await openRadixMenu(page, 'project-more-series-source-book');
  await menu.getByTestId('project-create-series-series-source-book').click();

  const dialog = page.getByTestId('create-series-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Цифровое политбюро');
  await expect(dialog).toContainText('Текст оригинала не меняется');

  await dialog.getByTestId('series-plan-answer').fill(JSON.stringify(PLAN, null, 2));
  const preview = dialog.getByTestId('series-plan-preview');
  await expect(preview).toBeVisible();
  await expect(preview).toContainText('3 томов');
  await expect(preview).toContainText('6 глав');
  await expect(dialog.getByTestId('series-plan-volume-0')).toContainText('Бункер');

  await dialog.getByTestId('create-series-submit').click();
  await expect(dialog).toHaveCount(0);

  // Три новые карточки рядом с оригиналом; оригинал остался на месте.
  await expect(page.getByText('Том первый: Пробуждение', { exact: true })).toBeVisible();
  await expect(page.getByText('Том второй: Созидание', { exact: true })).toBeVisible();
  await expect(page.getByText('Том третий: Наследие', { exact: true })).toBeVisible();
  await expect(page.getByTestId('project-title-series-source-book')).toBeVisible();
});
