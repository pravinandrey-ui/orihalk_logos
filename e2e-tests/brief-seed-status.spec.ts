import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { openContextSection } from './fixtures/contextPanel';

/**
 * Провенанс «структура из брифа уже создана».
 *
 * Раньше `applyBriefSeed` ничего не помечал, и панель на главе 1 всегда
 * предлагала основную кнопку «Сформировать структуру из брифа» — даже когда
 * структура была создана именно из этого брифа. Теперь у книги есть отметка
 * `briefSeedAppliedAt`, панель показывает статус и вторичную «Пересобрать».
 */

const BOOK: BookFixture = {
  id: 'brief-status-book',
  title: 'Замысел и структура',
  genre: 'Фэнтези',
  synopsis: 'Книга создана из брифа.',
  creativeBrief: {
    conflict: 'Ирис против Виктора',
    arc: 'Ирис учится доверять',
    hooks: ['Погоня по крышам порта'],
    turningPoints: ['Встреча с предателем'],
    finale: 'Развязка на маяке',
  },
  briefSeedAppliedAt: 1_700_000_000_000,
  chapters: [
    {
      id: 'bs-ch-1',
      number: 1,
      title: 'Погоня по крышам порта',
      plan: 'Погоня по крышам порта.',
    },
  ],
};

test('применённая структура показывает статус вместо основной кнопки', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Карточка замысла — раздел правой области: открываем её значком.
  await openContextSection(page, /Замысел/);

  const status = page.getByTestId('brief-seed-status');
  await expect(status).toBeVisible();
  await expect(status).toContainText('Структура из брифа уже создана');

  // Вторичное действие остаётся, но основного больше нет.
  await expect(page.getByTestId('brief-seed-rebuild')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Сформировать структуру из брифа' })
  ).toHaveCount(0);
});
