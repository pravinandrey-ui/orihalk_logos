import { expect, test } from './fixtures/app';
import { gotoApp, seedBooks, type BookFixture } from './fixtures/book';

/**
 * «Серия»: тома, общий канон и конфликты.
 *
 * Проверяем не только открытие: правка общей сущности должна уйти во все
 * выбранные книги и снять конфликт, иначе «общий канон» остался бы картинкой.
 */

const SERIES = 'series-e2e';

function volume(id: string, title: string, period: string, description: string): BookFixture {
  return {
    id,
    title,
    genre: 'Научная фантастика',
    synopsis: `${title}. Синопсис.`,
    seriesId: SERIES,
    seriesPeriod: period,
    chapters: [
      { id: `${id}-ch1`, number: 1, title: 'Первая', plan: '', content: 'Текст.' },
    ],
    entities: {
      characters: [
        {
          id: `${id}-gromov`,
          name: 'Громов',
          description,
          status: 'active',
          voice: 'технические фразы',
        },
      ],
      locations: [],
      items: [],
      plotLines: [],
    },
  };
}

const BOOKS = [
  volume('series-b1', 'Пробуждение', '2026–2027', 'Создатель проекта.'),
  volume('series-b2', 'Созидание', '2027–2031', 'Создатель и реформатор.'),
  volume('series-b3', 'Наследие', '2032–2133', 'Архивный голос совести.'),
];

test('серия открывается с бейджа, показывает тома и снимает конфликт правкой', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBooks(page, BOOKS);
  await gotoApp(page);

  await page.getByTestId('project-series-open-series-b1').click();
  const dialog = page.getByTestId('series-overview-dialog');
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('series-volume-0')).toContainText('Пробуждение');
  await expect(page.getByTestId('series-volume-2')).toContainText('Наследие');

  await page.getByTestId('series-tab-conflicts').click();
  await expect(page.getByTestId('series-conflicts')).toContainText('Громов');
  await page.getByTestId('series-conflict-characters-Громов').getByRole('button', { name: 'Исправить' }).click();

  const description = page.getByTestId('series-entity-description');
  await expect(description).toBeVisible();
  await description.fill('Создатель проекта, инженер-системщик.');
  await page.getByTestId('series-entity-save').click();

  await expect(page.getByTestId('series-conflicts')).toContainText('Расхождений нет');
  await expect(page.getByTestId('series-tab-conflicts')).toContainText('Конфликты (0)');
});
