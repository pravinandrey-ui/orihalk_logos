import { test, expect } from './fixtures/app';
import { gotoApp, seedBook } from './fixtures/book';
import { openContextSection } from './fixtures/contextPanel';

/**
 * Диалог «Непрерывная генерация» ведёт книгу к финалу.
 *
 * Проверяем сквозную арифметику движения к финалу: размер прогона по умолчанию
 * равен остатку до финала, запрос больше остатка предупреждает о сдвиге финала и
 * требует подтверждения, а подтверждение обновляет целевое число глав книги.
 */
test('диалог генерации идёт до финала и подтверждает расширение книги', async ({ page }) => {
  await seedBook(page, {
    id: 'book-finale-road',
    title: 'Стеклянный порт',
    genre: 'Проза',
    synopsis: 'Порт, из которого уходят корабли без команды.',
    targetChapterCount: 4,
    chapters: [
      { id: 'chapter-1', number: 1, title: 'Прибытие', content: 'Корабль пришёл пустым.' },
      { id: 'chapter-2', number: 2, title: 'Список пассажиров', content: 'В списке не было имён.' },
    ],
  });
  await gotoApp(page);

  // Карточка «Арки и финал» живёт в разделе правой области: открываем его
  // заранее, потому что дальше диалог прогона перекроет полосу значков.
  await openContextSection(page, /Арки и финал/);

  // У кнопки прогона есть доступное имя даже на мобильном (одна иконка + текст на ≥sm).
  const openGeneration = page.getByRole('button', { name: 'Непрерывная генерация' });
  await expect(openGeneration).toBeVisible();
  await openGeneration.click();

  const dialog = page.getByRole('dialog', { name: 'Непрерывная генерация книги' });
  const road = dialog.getByTestId('generation-finale-road');
  await expect(road).toBeVisible();
  await expect(road).toContainText('До финала осталось 2 главы');
  await expect(road).toContainText('написано 2 из 4');

  // Главный CTA — одна иконка и одно доступное имя.
  const startButton = dialog.getByRole('button', { name: 'Запустить', exact: true });
  await expect(startButton).toHaveCount(1);

  const countInput = dialog.getByLabel('Сколько глав сгенерировать');
  await expect(countInput).toHaveValue('2');
  await expect(dialog.getByText(/по умолчанию генерируем до финала/)).toBeVisible();

  // Старт — с первой главы без текста, а не с открытой: две написанные главы
  // прогон не трогает.
  const startInput = dialog.getByLabel('Начать с главы');
  await expect(startInput).toHaveValue('3');
  await expect(dialog.getByTestId('generation-start-hint')).toHaveText(
    /Глава 2 уже написана — прогон её не тронет/
  );

  // Запрос больше остатка: книга расширится, финал сместится. Старт с 3-й главы:
  // 3 + 5 − 1 = 7 — до этой главы и вырастет книга.
  await countInput.fill('5');
  const warning = dialog.getByTestId('generation-overrun-warning');
  await expect(warning).toBeVisible();
  await expect(warning).toContainText('расширит книгу до 7 глав');

  await startButton.click();

  const overrunDialog = page.getByRole('dialog', { name: 'Расширить книгу до 7 глав?' });
  await expect(overrunDialog).toBeVisible();
  await expect(overrunDialog).toContainText('До финала оставалось 2 главы, запрошено 5 глав');

  await overrunDialog.getByRole('button', { name: 'Расширить и запустить' }).click();
  await expect(overrunDialog).toBeHidden();

  // Подтверждение обновило цель книги: счётчик движения к финалу в карточке.
  // Секцию не раскрываем: диалог прогона ещё открыт и скрывает панель от
  // дерева доступности, а `toContainText` читает разметку и без этого.
  const distance = page.getByTestId('finale-card-distance');
  await expect(distance).toContainText('2 из 7');
  await expect(distance).toContainText('До финала осталось 5 глав');
});
