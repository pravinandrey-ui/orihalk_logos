import { test, expect } from './fixtures/app';
import { gotoApp, seedBook } from './fixtures/book';
import { openContextSection } from './fixtures/contextPanel';

/**
 * Карточка «Арки и финал» в панели «Контекст» — read-only срез книги.
 *
 * Проверяем три обещания карточки: она показывает сквозной счётчик движения к
 * финалу («Главы: 1 из 4 · До финала осталось 3 главы»), прогресс по сюжетным
 * линиям (сейчас «Закрыто 1 из 2») и её единственная кнопка открывает
 * существующий `FinaleDialog` (через шину команд, а не собственную копию).
 */
test('открыть финализацию из карточки «Арки и финал»', async ({ page }) => {
  await seedBook(page, {
    id: 'book-finale-card',
    title: 'Соляной маяк',
    genre: 'Мистика',
    synopsis: 'Смотритель маяка ищет пропавшего брата.',
    targetChapterCount: 4,
    chapters: [
      { id: 'chapter-1', number: 1, title: 'Ночная смена', content: 'Маяк включился сам.' },
      { id: 'chapter-2', number: 2, title: 'Пустой причал', plan: 'План второй главы' },
    ],
    plotLines: [
      {
        id: 'plot-1',
        name: 'Исчезновение Моргана Кроу',
        description: 'Смотритель ищет брата.',
        status: 'in_progress',
        importance: 'main',
      },
      {
        id: 'plot-2',
        name: 'Долг капитана',
        description: 'Капитан расплатился с портом.',
        status: 'resolved',
        importance: 'main',
      },
    ],
  });
  await gotoApp(page);

  // Секция «Арки и финал» свёрнута по умолчанию: раскрываем её перед чтением.
  await openContextSection(page, /Арки и финал/);

  // Правая панель рендерится в `Index.tsx` и знает о финале только книжный срез.
  const card = page.getByTestId('finale-card');
  await expect(card).toBeVisible();

  // Сквозной счётчик движения к финалу: написанные главы против цели книги.
  const distance = card.getByTestId('finale-card-distance');
  await expect(distance).toBeVisible();
  await expect(distance).toContainText('1 из 4');
  await expect(distance).toContainText('До финала осталось 3 главы');

  await expect(card.getByText('Закрыто 1 из 2')).toBeVisible();
  await expect(card.getByText('Открытых основных арок: 1.')).toBeVisible();

  // Кнопка не дублирует планирование: она открывает общий диалог на шаге режима.
  await card.getByTestId('finale-card-open').click();
  const dialog = page.getByRole('dialog', { name: 'Финализация книги' });
  await expect(dialog.getByText('Тип финала', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /^Закрытый/ })).toBeVisible();
});

test('счётчик до финала показывает написанный финал', async ({ page }) => {
  await seedBook(page, {
    id: 'book-finale-written',
    title: 'Тихий рейд',
    genre: 'Проза',
    synopsis: 'Двое возвращаются из рейда.',
    targetChapterCount: 2,
    chapters: [
      { id: 'chapter-1', number: 1, title: 'Утро', content: 'Утро началось с тишины.' },
      { id: 'chapter-2', number: 2, title: 'Возвращение', content: 'Они вернулись домой.' },
    ],
  });
  await gotoApp(page);

  await openContextSection(page, /Арки и финал/);
  const distance = page.getByTestId('finale-card-distance');
  await expect(distance).toContainText('2 из 2');
  await expect(distance).toContainText('Финал написан: 2 из 2 глав');
});
