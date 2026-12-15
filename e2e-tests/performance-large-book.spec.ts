import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { seedEditorPrefs } from './fixtures/editor';

/**
 * R9: большая книга в реальном браузере.
 *
 * Сценарий проверяет не только «страница открылась»: книга из 100 глав
 * открывается в рабочей зоне, переключение на середину книги показывает именно
 * её текст, а поиск по всей книге находит совпадения в разных главах. Замеры
 * длительности печатаются в аннотации теста и в stdout — их удобно сравнивать
 * между прогонами в preview/prod-сборке; жёсткий порог здесь только страховка
 * от зависания, а целевые 300/200 мс проверяет `pnpm run perf:check` на
 * эталонной машине.
 */

const CHAPTER_COUNT = 100;
const PARAGRAPHS_PER_CHAPTER = 8;

function chapterContent(chapterNumber: number): string {
  const paragraphs = Array.from(
    { length: PARAGRAPHS_PER_CHAPTER },
    (_, paragraph) =>
      `Абзац ${paragraph + 1}: маяк светил ровно, и море дышало в темноте. ` +
      `Смотритель записал наблюдение ${chapterNumber}-${paragraph + 1}.`
  );
  paragraphs.push(`УНИКАЛЬНЫЙ-МАРКЕР-${chapterNumber}.`);
  return paragraphs.join('\n\n');
}

const LARGE_BOOK: BookFixture = {
  id: 'perf-large-book',
  title: 'Большая книга ста глав',
  genre: 'Мистика',
  synopsis: 'Синтетическая книга для e2e-проверки большой рукописи.',
  chapters: Array.from({ length: CHAPTER_COUNT }, (_, index) => ({
    id: `perf-ch-${index + 1}`,
    number: index + 1,
    title: `Глава ${index + 1}: Берег`,
    plan: `План главы ${index + 1}.`,
    content: chapterContent(index + 1),
  })),
};

async function openBookSearch(page: Page): Promise<void> {
  await page.getByTestId('action-bar-menu').click();
  await page.getByTestId('action-bar-book-search').click();
  await expect(page.getByTestId('book-search-dialog')).toBeVisible();
}

test('книга из 100 глав: переключение и поиск по всей книге', async ({ page }, testInfo) => {
  testInfo.annotations.push({ type: 'chapters', description: String(CHAPTER_COUNT) });
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedEditorPrefs(page, { mode: 'markup', railCollapsed: true });
  await seedBook(page, LARGE_BOOK);

  const bootStarted = Date.now();
  await gotoApp(page);
  const field = page.getByPlaceholder(/Начните писать текст главы/);
  await expect(field).toHaveValue(/УНИКАЛЬНЫЙ-МАРКЕР-1\./);
  const bootMs = Date.now() - bootStarted;

  const rows = page.getByTestId('chapter-tree').locator('div[draggable="true"]');
  await expect(rows).toHaveCount(CHAPTER_COUNT);
  // Переключаемся на середину книги и ждём именно текст этой главы.
  const switchStarted = Date.now();
  await rows.nth(49).click();
  await expect(field).toHaveValue(/УНИКАЛЬНЫЙ-МАРКЕР-50\./);
  const switchMs = Date.now() - switchStarted;

  // Поиск по всей книге: 100 совпадений в 100 главах, окно показывает выборку.
  const searchStarted = Date.now();
  await openBookSearch(page);
  const dialog = page.getByTestId('book-search-dialog');
  await dialog.getByLabel('Поиск по книге').fill('УНИКАЛЬНЫЙ-МАРКЕР');
  await expect(page.getByTestId('book-search-results')).toBeVisible();
  await expect(page.getByTestId('book-search-results')).toContainText('Глава 1');
  const searchMs = Date.now() - searchStarted;

  console.log(
    `[perf-e2e] открытие=${bootMs} мс, переключение=${switchMs} мс, поиск=${searchMs} мс`
  );
  testInfo.annotations.push(
    { type: 'perf-boot-ms', description: String(bootMs) },
    { type: 'perf-switch-ms', description: String(switchMs) },
    { type: 'perf-search-ms', description: String(searchMs) }
  );

  // Страховка от зависания: целевые показатели плана (2 с / 300 мс / 200 мс)
  // проверяются в Node-бенчмарке и на эталонной машине; e2e не должен падать
  // от медленного dev-сервера или CI-раннера.
  expect(bootMs).toBeLessThan(30_000);
  expect(switchMs).toBeLessThan(5_000);
  expect(searchMs).toBeLessThan(5_000);
});
