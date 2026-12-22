import { test, expect } from './fixtures/app';
import { gotoApp, seedBook } from './fixtures/book';
import { seedEditorPrefs } from './fixtures/editor';

const OLD_TEXT = 'Старый первый абзац.\n\n* * *\n\nСтарая вторая сцена.';
const MIDDLE_TEXT = 'Средний первый абзац.\n\n* * *\n\nСтарая вторая сцена.';
const CURRENT_TEXT = 'Текущий первый абзац.\n\n* * *\n\nТекущая вторая сцена.';

/**
 * Сравнение версий одной главы: два варианта показываются по сценам, различия
 * подсвечены, варианты можно менять и откатывать только после подтверждения.
 */
test('сравнивает две версии одной главы по сценам и откатывает только после подтверждения', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // Спека про историю версий: текстом удобнее управлять в режиме «разметка видна».
  await seedEditorPrefs(page, { mode: 'markup', railCollapsed: false });
  const now = Date.now();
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
            id: 'snapshot-old',
            timestamp: now - 120_000,
            content: OLD_TEXT,
            description: 'Старый черновик',
            wordCount: 6,
          },
          {
            id: 'snapshot-middle',
            timestamp: now - 60_000,
            content: MIDDLE_TEXT,
            description: 'Средний черновик',
            wordCount: 6,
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

  await page.getByTestId('action-bar-menu').click();
  await page.getByTestId('action-bar-chapter-history').click();

  const compare = page.getByRole('dialog', { name: /Сравнение версий главы/ });
  await expect(compare).toBeVisible();
  await expect(compare.getByTestId('version-compare-left-select')).toHaveValue('snapshot-middle');
  await expect(compare.getByTestId('version-compare-right-select')).toHaveValue('current');

  // Обе версии разбиты на сцены, различия подсвечены.
  await expect(compare.getByTestId('version-compare-left-scene-0')).toContainText('Средний');
  await expect(compare.getByTestId('version-compare-right-scene-0')).toContainText('Текущий');
  await expect(compare.getByTestId('version-compare-left-scene-1')).toContainText(
    'Старая вторая сцена.'
  );
  await expect(compare.getByTestId('version-compare-right-scene-1')).toContainText(
    'Текущая вторая сцена.'
  );
  await expect(compare.getByTestId('version-compare-stats')).toContainText('слов');

  // Можно выбрать другую сохранённую версию и поменять варианты местами.
  await compare.getByTestId('version-compare-left-select').selectOption('snapshot-old');
  await expect(compare.getByTestId('version-compare-left-scene-0')).toContainText('Старый');
  await compare.getByTestId('version-compare-swap').click();
  await expect(compare.getByTestId('version-compare-left-select')).toHaveValue('current');
  await expect(compare.getByTestId('version-compare-right-select')).toHaveValue('snapshot-old');

  // Откат — только по кнопке и подтверждению.
  await compare.getByTestId('version-compare-revert-right').click();
  const confirm = page.getByTestId('confirm-dialog');
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText('Планы и саммари глав 2');
  await confirm.getByTestId('confirm-dialog-cancel').click();
  await expect(confirm).toHaveCount(0);
  await expect(editor).toHaveValue(CURRENT_TEXT);

  await compare.getByTestId('version-compare-revert-right').click();
  await page.getByTestId('confirm-dialog-accept').click();

  // После подтверждения текст главы заменяется выбранной версией.
  await expect(editor).toHaveValue(OLD_TEXT);
  await expect(page.getByText('Версия восстановлена')).toBeVisible();
});
