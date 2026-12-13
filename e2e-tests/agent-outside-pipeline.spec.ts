import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { openRadixMenu } from './helpers/radixMenu';

/**
 * Агент вне прогона: пункт меню «…» → «Проверки и правка».
 *
 * Книга здесь без этапа бета-читателя — ровно тот случай, где пункт раньше гас
 * без объяснения. Инвариант «один запуск этапа» запрещает второму входу запускать
 * этап, но у агента, которого в этапах книги нет, другого входа нет вовсе:
 * поэтому пункт получает метку «вне прогона» и запускается **сразу** тем же
 * диспетчером, что палитра команд (`run-agent` → `runAgentFromPalette`).
 *
 * Проверяем три вещи, и ни одна не видна по коду: пункт не погас, метка говорит
 * правду до клика, а после клика текущий этап не подменился.
 */

const BOOK: BookFixture = {
  id: 'adhoc-book-1',
  title: 'Вне прогона',
  genre: 'Проза',
  synopsis: 'Книга без этапа бета-читателя.',
  pipeline: {
    id: 'adhoc-pipeline',
    name: 'Только текст',
    stages: [
      {
        id: 'text',
        agentId: 'writer',
        kind: 'prose',
        label: 'Текст',
        icon: 'pen',
        enabled: true,
        mode: 'api',
      },
    ],
  },
  chapters: [
    {
      id: 'adhoc-ch-1',
      number: 1,
      title: 'Глава первая',
      plan: 'Мария возвращается в город.',
      content: 'Мария вернулась в город, из которого уехала десять лет назад.',
    },
  ],
};

test('агент вне прогона запускается из меню, а не делает этап текущим', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Канал «Чат»: запуск без ключа открывает диалог этапа, а не спрашивает ключ.
  await page.getByTestId('stage-channel-external').click();
  await expect(page.getByTestId('stage-channel-external')).toHaveAttribute('aria-pressed', 'true');

  // Текущий этап до действия — чтобы проверить, что запуск его не подменил.
  // Читаем через DOM: у книги с текстом «Текст» уже выполнен, и текущим может
  // быть другой чип (или ни один) — сравниваем именно «до/после».
  const currentChipId = () =>
    page.evaluate(
      () =>
        document.querySelector('[data-chip-id][aria-current="step"]')?.getAttribute('data-chip-id') ??
        null
    );
  const currentBefore = await currentChipId();

  const menu = await openRadixMenu(page, 'action-bar-menu');
  await menu.getByRole('menuitem', { name: 'Проверки и правка' }).hover();

  const item = page.getByRole('menuitem', { name: /Бета-читатель/ });
  await expect(item).toBeVisible();
  await expect(item).toBeEnabled();
  // Метка читается до клика: это запуск, а не навигация по этапам.
  await expect(item).toContainText('вне прогона');
  await expect(item).toContainText('запустится сразу, без этапа');

  await item.click();

  // Сразу диалог внешнего этапа — ни «Деталей», ни вопроса о ключе API.
  await expect(
    page.getByRole('dialog', { name: /Внешний чат: Бета-читатель/ })
  ).toBeVisible();

  // Текущий этап остался прежним: пункт не сделал этап текущим, потому что
  // этапа бета-читателя в книге нет.
  expect(await currentChipId()).toBe(currentBefore);
});
