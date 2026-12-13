import { test, expect } from './fixtures/app';
import { gotoApp, seedBook } from './fixtures/book';

/**
 * Счастливый путь финализации книги без ключа API: приложение автосоздаёт
 * книгу-образец с открытой сюжетной линией, поэтому финализатор отдаёт
 * детерминированный план и диалог доходит до шага «План».
 */
test('предложить план завершения книги из меню «…»', async ({ page }) => {
  await gotoApp(page);

  // Новый запуск начинается с «Книг»: книга-образец создаётся, но рабочая зона
  // сама не открывается — входим в книгу главной кнопкой карточки. Подпись
  // зависит от того, выбрана ли книга уже («Продолжить») или нет («Открыть»).
  await page
    .getByRole('button', { name: /^(Открыть|Продолжить)$/ })
    .first()
    .click();

  // Строка инструментов рабочей зоны.
  const moreActions = page.getByRole('button', { name: /Дополнительные действия/ });
  await expect(moreActions).toBeVisible();
  await moreActions.click();

  // Меню «…» → «Генерация» → «Финализировать книгу…»
  await page.getByRole('menuitem', { name: 'Генерация' }).hover();
  await page.getByRole('menuitem', { name: /Финализировать книгу/ }).click();

  // Шаг «Режим»: карточки типов финала. `getByText` без `exact` нечувствителен к
  // регистру и цепляет ещё и подзаголовок («…тип финала, план завершения…»).
  const dialog = page.getByRole('dialog', { name: 'Финализация книги' });
  await expect(dialog.getByText('Тип финала', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /^Закрытый/ })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /^Гибридный/ })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /^Открытый/ })).toBeVisible();

  // Канал по умолчанию — внешний чат (приложение работает без ключа). Здесь
  // проверяется API-ветка с детерминированным фолбэком, поэтому переключаем
  // канал явно: подпись главной кнопки следует за ним.
  await dialog.getByTestId('finale-channel').getByRole('button', { name: 'API' }).click();

  // Тип финала «Гибридный» + план завершения.
  await dialog.getByRole('button', { name: /^Гибридный/ }).click();
  await dialog.getByRole('button', { name: /Предложить план завершения/ }).click();

  // Шаг «План»: полнота «план ↔ факт» и оценка линий книги-образца.
  await expect(dialog.getByText('Полнота плана ↔ факта')).toBeVisible();
  await expect(dialog.getByText('Оценка линий')).toBeVisible();
  await expect(dialog.getByText('Исчезновение Моргана Кроу')).toBeVisible();
  await expect(dialog.getByRole('button', { name: /Применить план/ })).toBeVisible();

  // «Применить план» — фиксация решения, а не приглашение к следующему экрану:
  // диалог закрывается, аудит третьим шагом больше не открывается.
  await dialog.getByTestId('finale-apply').click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Индекс целостности финала')).toHaveCount(0);
});

/**
 * Аудит финала — отдельный вход из меню «…» строки рабочей зоны. Раньше он был
 * третьим шагом диалога плана: простыня данных, пять кнопок внизу и блок
 * «Отметить книгу завершённой» — три решения в одном экране.
 */
test('аудит финала открывается отдельным входом и не предлагает завершить ненаписанную книгу', async ({
  page,
}) => {
  // Канал книги — API: без ключа аудитор отвечает детерминированно, и отчёт
  // считается на месте, а не уходит заданием в чат.
  await seedBook(page, {
    id: 'book-finale-audit-entry',
    title: 'Соляной маяк',
    genre: 'Мистика',
    synopsis: 'Смотритель маяка ищет пропавшего брата.',
    targetChapterCount: 3,
    generationChannel: 'api',
    chapters: [
      { id: 'chapter-1', number: 1, title: 'Ночная смена', content: 'Маяк включился сам.' },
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

  await page.getByRole('button', { name: /Дополнительные действия/ }).click();
  await page.getByRole('menuitem', { name: 'Генерация' }).hover();
  await page.getByRole('menuitem', { name: /Аудит финала/ }).click();

  const dialog = page.getByRole('dialog', { name: 'Финализация книги' });
  // Книга-образец без написанного финала: аудит работает локально и говорит об этом.
  await expect(dialog.getByTestId('finale-audit-pending')).toBeVisible();
  // Отметка завершённости — решение о книге, а не награда за аудит: до финала
  // блока нет вовсе.
  await expect(dialog.getByTestId('finale-completion-block')).toHaveCount(0);
  await expect(dialog.getByTestId('finale-audit-close')).toBeVisible();
});
