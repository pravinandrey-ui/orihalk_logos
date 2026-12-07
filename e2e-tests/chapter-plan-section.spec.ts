import { test, expect } from './fixtures/app';
import { gotoApp, seedBook } from './fixtures/book';
import { openContextSection } from './fixtures/contextPanel';

/**
 * План главы приходит свободным текстом, но часть блоков в него добавляет само
 * приложение. Проверяем, что раздел «План и ориентиры» открывается значком
 * справа и показывает план разобранным на отдельные элементы.
 */
const PLAN = [
  'Вводная сцена: Виктор сходит с парома в Блэкпорте.',
  'Итог прошлой главы: маяк погас, а смотритель пропал.',
  'Ориентиры из предыдущей главы:\n1. Осмотреть подвал маяка.\n2. Найти дневник смотрителя.',
  'Задачи в работу (из идей главы 1):\n1. Поговорить с трактирщиком.',
  'Погоня заканчивается на пирсе без ответов.',
].join('\n\n');

test('разбирает план главы на элементы при открытии раздела', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, {
    id: 'e2e-plan-book',
    title: 'Плановая книга',
    genre: 'Мистический детектив',
    synopsis: 'Тестовая книга для проверки раздела плана.',
    chapters: [
      {
        id: 'plan-ch-1',
        number: 1,
        title: 'Глава 1: Пролог',
        plan: PLAN,
        content: 'Текст главы.',
      },
    ],
  });

  await gotoApp(page);

  // Пока раздел не открыт, справа только полоса значков: содержимого нет.
  await expect(page.getByTestId('chapter-plan-section')).toHaveCount(0);

  await openContextSection(page, /План и ориентиры/);
  await expect(page.getByTestId('chapter-plan-section')).toBeVisible();

  // Каждый структурный блок — своя карточка; незнакомый заголовок не теряется.
  await expect(page.getByTestId('plan-block')).toHaveCount(4);
  await expect(page.getByText('Итог прошлой главы', { exact: true })).toBeVisible();
  await expect(page.getByText('Ориентиры из предыдущей главы', { exact: true })).toBeVisible();
  await expect(page.getByText('Задачи в работу (из идей главы 1)', { exact: true })).toBeVisible();

  // Нумерованные пункты и свободный текст плана остаются на месте.
  await expect(page.getByText('Осмотреть подвал маяка.', { exact: true })).toBeVisible();
  await expect(page.getByText('Виктор сходит с парома в Блэкпорте.', { exact: true })).toBeVisible();
  await expect(page.getByText('Погоня заканчивается на пирсе без ответов.', { exact: true })).toBeVisible();

  // Счётчик считает **пункты**, а не блоки: 1 (итог) + 2 (ориентиры) + 1
  // (задачи) = 4. Раньше он показывал «3» (по блокам) и расходился с числом
  // ориентиров на кнопке переноса.
  const counter = page.getByTestId('chapter-plan-item-count');
  await expect(counter).toHaveText('4 ориентира');
  await expect(counter).toHaveAttribute('title', /из них 1 перенесено из идей/);
});
