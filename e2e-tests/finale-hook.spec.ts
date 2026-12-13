import { test, expect } from './fixtures/app';
import { gotoApp, seedBook } from './fixtures/book';
import { openContextSection } from './fixtures/contextPanel';

/**
 * Финал: ручное «закрыть линию» убрано — закрытие фиксирует Хранитель мира по
 * тексту главы. Из аудита можно только оставить линию крючком на продолжение:
 * статус `abandoned` + причина в «как закрыта». Без ключа API финализатор и
 * аудитор отвечают детерминированно, поэтому сценарий проходит целиком.
 *
 * Аудит — отдельный вход из меню «…»: «Применить план» закрывает диалог плана,
 * а не уводит третьим шагом в проверку.
 */
test('оставить открытую линию крючком из аудита финала', async ({ page }) => {
  await seedBook(page, {
    id: 'book-finale-hook',
    title: 'Соляной маяк',
    genre: 'Мистика',
    synopsis: 'Смотритель маяка ищет пропавшего брата.',
    targetChapterCount: 3,
    // Канал книги — API: без ключа финализатор и аудитор отвечают
    // детерминированно, поэтому оба шага считаются на месте.
    generationChannel: 'api',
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
    ],
  });
  await gotoApp(page);

  // Карточка «Арки и финал» свёрнута по умолчанию и открывает общий диалог
  // финализации на шаге режима — сначала раскрываем секцию.
  await openContextSection(page, /Арки и финал/);
  await page.getByTestId('finale-card-open').click();
  const dialog = page.getByRole('dialog', { name: 'Финализация книги' });
  await expect(dialog.getByText('Тип финала', { exact: true })).toBeVisible();

  // Гибридный финал допускает крючок: план → применение. Дальше диалог
  // закрывается — аудит открывается отдельным входом.
  await dialog.getByRole('button', { name: /^Гибридный/ }).click();
  await dialog.getByRole('button', { name: /Предложить план завершения/ }).click();
  await expect(dialog.getByText('Полнота плана ↔ факта')).toBeVisible();
  await dialog.getByTestId('finale-apply').click();
  await expect(dialog).toBeHidden();

  // Меню «…» → «Генерация» → «Аудит финала…»
  await page.getByRole('button', { name: /Дополнительные действия/ }).click();
  await page.getByRole('menuitem', { name: 'Генерация' }).hover();
  await page.getByRole('menuitem', { name: /Аудит финала/ }).click();

  await expect(dialog.getByText('Индекс целостности финала')).toBeVisible();
  // Отметка завершённости — решение о книге, а не о финале: до написанного
  // финала блока нет вовсе.
  await expect(dialog.getByTestId('finale-completion-block')).toHaveCount(0);

  // Открытая линия одна и выбрана по умолчанию: блок крючка появляется в своём
  // месте, рядом с ним причина.
  await dialog.getByTestId('finale-audit-hook-open').click();
  await expect(dialog.getByTestId('finale-hook-block')).toBeVisible();

  const reason = dialog.getByLabel('Причина крючка');
  await expect(reason).toBeVisible();
  await reason.fill('Завязка для второй книги: Морган вернётся.');
  await dialog.getByRole('button', { name: 'Оставить крючком', exact: true }).click();

  // Линия стала крючком (abandoned) — аудит пересчитан, открытых линий нет.
  await expect(dialog.getByText('Открытых сюжетных линий нет — все арки закрыты.')).toBeVisible();
});
