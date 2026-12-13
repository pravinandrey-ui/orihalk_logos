import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook } from './fixtures/book';
import { openRadixMenu } from './helpers/radixMenu';
import { makeBook, makeChapter } from '../src/test/factories';

/**
 * Саммари произведения живёт на карточке книги в менеджере проектов: арки
 * собираются из саммари глав (порог — объём одной главы, дефолт 1600 слов), а
 * «Написать продолжение» открывается только у завершённой книги.
 */

/** Текст главы заданного объёма: фикстура сама считает по нему `wordCount`. */
function filler(prefix: string, words: number): string {
  return Array.from({ length: words }, (_, index) => `${prefix}${index % 9}`).join(' ');
}

const BOOK = makeBook({
  id: 'arc-book-1',
  title: 'Чёрный маяк',
  synopsis: 'Смотритель маяка исчезает в ночь шторма, и его дочь идёт по следу.',
  chapters: [
    makeChapter({
      id: 'ch-1',
      number: 1,
      title: 'Маяк',
      summary: 'Ирис находит компас отца и теряет Виктора.',
      content: filler('маяк', 900),
    }),
    makeChapter({
      id: 'ch-2',
      number: 2,
      title: 'Схватка',
      summary: 'Виктор погибает на камнях у рифа.',
      content: filler('риф', 900),
    }),
    makeChapter({
      id: 'ch-3',
      number: 3,
      title: 'Город',
      summary: 'Ирис уходит в город и ищет след в порту.',
      content: filler('город', 400),
    }),
    makeChapter({
      id: 'ch-4',
      number: 4,
      title: 'Порт',
      summary: 'В порту Ирис встречает смотрителя лодочной станции.',
      content: filler('порт', 300),
    }),
  ],
});

/** Приложение стартует в рабочей зоне — открываем список книг. */
async function openProjects(page: Page): Promise<void> {
  await gotoApp(page);
  await page.getByRole('button', { name: 'Книги', exact: true }).click();
}

test('карточка открывает саммари арок и копирует текст', async ({ page }) => {
  await seedBook(page, BOOK);
  await openProjects(page);

  await page.getByRole('button', { name: 'Саммари произведения' }).click();

  const dialog = page.getByRole('dialog', { name: 'Саммари произведения' });
  await expect(dialog.getByRole('heading', { name: 'Саммари произведения' })).toBeVisible();

  // Первые две главы сворачиваются в арку, остальные остаются «хвостом».
  await expect(dialog.getByTestId('work-summary-arc')).toHaveCount(1);
  await expect(dialog.getByTestId('work-summary-arc')).toContainText('Главы 1–2');
  await expect(dialog.getByTestId('work-summary-tail')).toContainText(
    'Ирис уходит в город и ищет след в порту.'
  );

  // Обратная связь копирования — подпись самой кнопки (`ui/copy-button`:
  // «Скопировать» → «Скопировано»), а не отдельный тост: тост остался только
  // для сбоя записи в буфер.
  await dialog.getByRole('button', { name: 'Скопировать текст' }).click();
  await expect(dialog.getByRole('button', { name: 'Скопировано' })).toBeVisible();

  // Продолжение закрыто, пока книга не отмечена завершённой.
  await expect(dialog.getByRole('button', { name: 'Написать продолжение' })).toBeDisabled();
});

test('завершение книги открывает продолжение цикла', async ({ page }) => {
  await seedBook(page, BOOK);
  await openProjects(page);

  // Продолжение цикла — редкое действие, оно живёт в меню «…» карточки: на
  // самой карточке осталось одно главное действие, «Продолжить». Пока книга не
  // завершена, пункт выключен и объясняет причину.
  const before = await openRadixMenu(page, 'project-more-arc-book-1');
  const blockedItem = before.getByTestId('project-continue-cycle-arc-book-1');
  await expect(blockedItem).toBeDisabled();
  await expect(blockedItem).toContainText('Доступно после завершения книги');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Саммари произведения' }).click();
  const dialog = page.getByRole('dialog', { name: 'Саммари произведения' });
  await dialog.getByRole('button', { name: 'Отметить книгу завершённой' }).click();
  // Выход у диалога один — крестик шапки (кнопка «Закрыть» из подвала убрана).
  await dialog.getByRole('button', { name: 'Закрыть' }).click();
  // Окно должно исчезнуть до следующего клика: пока Radix снимает слой, его
  // `pointer-events` ещё перекрывает карточку, и первое нажатие по «…» съедается.
  await expect(dialog).toHaveCount(0);

  await expect(page.getByText('Завершена', { exact: true })).toBeVisible();

  const after = await openRadixMenu(page, 'project-more-arc-book-1');
  const continueItem = after.getByTestId('project-continue-cycle-arc-book-1');
  await expect(continueItem).toBeEnabled();
  await continueItem.click();

  const continuation = page.getByRole('dialog', { name: 'Продолжение цикла' });
  await expect(continuation.getByLabel('Название')).toHaveValue('Чёрный маяк — продолжение');
  await continuation.getByRole('button', { name: 'Создать книгу' }).click();

  // Новая книга появляется в списке проектов (заголовок карточки, не шапка приложения).
  await expect(
    page.getByRole('heading', { name: 'Чёрный маяк — продолжение' })
  ).toBeVisible();
});
