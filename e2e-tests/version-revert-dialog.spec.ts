import { test, expect } from './fixtures/app';
import { gotoApp, seedBook } from './fixtures/book';
import { seedEditorPrefs } from './fixtures/editor';

const CURRENT_TEXT = 'Текущий текст главы.';
const SNAPSHOT_TEXT = 'Старый текст главы.';

/**
 * Откат версии больше не перезаписывает главу сразу: сначала открывается
 * сравнение «старая версия слева — текущая справа» с подсветкой изменений и
 * предупреждением о Библии и последующих главах, и только подтверждение
 * применяет откат.
 */
test('показывает сравнение версий и откатывает только после подтверждения', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // Спека про историю версий: текстом удобнее управлять в режиме «разметка видна».
  await seedEditorPrefs(page, { mode: 'markup', railCollapsed: false });
  await seedBook(page, {
    id: 'e2e-revert-book',
    title: 'Книга с историей версий',
    genre: 'Мистический детектив',
    synopsis: 'Тестовая книга для проверки отката версии.',
    chapters: [
      {
        id: 'revert-ch-1',
        number: 1,
        title: 'Глава 1: Пролог',
        plan: 'Свободный план главы.',
        content: CURRENT_TEXT,
        contentHistory: [
          {
            id: 'snapshot-1',
            timestamp: Date.now() - 60_000,
            content: SNAPSHOT_TEXT,
            description: 'Срез перед правкой',
          },
        ],
      },
      {
        id: 'revert-ch-2',
        number: 2,
        title: 'Глава 2: Ночь в маяке',
        content: 'Текст второй главы.',
      },
    ],
  });

  await gotoApp(page);

  const editor = page.getByPlaceholder(/Начните писать текст главы/);
  await expect(editor).toHaveValue(CURRENT_TEXT);

  // Меню «…» строки действий → «История версий» (действия главы переехали туда
  // из шапки редактора).
  await page.getByTestId('action-bar-menu').click();
  await page.getByTestId('action-bar-chapter-history').click();

  const history = page.getByRole('dialog');
  await expect(history.getByText('История версий текста')).toBeVisible();
  await expect(history.getByText('Срез перед правкой')).toBeVisible();
  // Быстрый стат отличий от текущего текста.
  await expect(history.getByText('слов к текущей')).toBeVisible();

  await history.getByRole('button', { name: 'Откатить', exact: true }).click();

  const revert = page.getByRole('dialog');
  await expect(revert.getByText(/^Откат к версии от /)).toBeVisible();
  await expect(revert.getByText('Текущая версия')).toBeVisible();
  await expect(revert.getByText(/^Версия · /)).toBeVisible();
  await expect(revert.getByText('добавлено в текущей')).toBeVisible();
  await expect(revert.getByText('удалено относительно старой')).toBeVisible();

  // Изменения подсвечены: удалённый фрагмент зачёркнут в старой колонке,
  // добавленный показан в текущей.
  await expect(revert.getByText('Старый', { exact: true })).toHaveClass(/line-through/);
  await expect(revert.getByText('Текущий', { exact: true })).toBeVisible();

  // Предупреждение о Библии и о последующих главах.
  await expect(revert.getByText(/Библия будет помечена как неактуальная/)).toBeVisible();
  await expect(revert.getByText(/Планы и саммари глав 2/)).toBeVisible();

  // «Отмена» ничего не меняет и возвращает к списку версий.
  await revert.getByRole('button', { name: 'Отмена' }).click();
  await expect(editor).toHaveValue(CURRENT_TEXT);

  await history.getByRole('button', { name: 'Откатить', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Откатить версию' }).click();

  // Только после подтверждения текст главы заменяется версией из среза.
  await expect(editor).toHaveValue(SNAPSHOT_TEXT);
  await expect(page.getByText('Версия восстановлена')).toBeVisible();
});
