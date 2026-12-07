import { expect, test } from './fixtures/app';
import { gotoApp, seedBook } from './fixtures/book';
import {
  IMPORT_BOOK,
  bulkyManuscript,
  importDialog,
  openImport,
  reachExternalAnalysis,
} from './fixtures/import';

/**
 * Адаптивность: **одна прокрутка на поверхность**.
 *
 * Два обещания, и оба про лишние полосы:
 *
 *  1. Ни на одной ширине документ не прокручивается по горизонтали. Это не
 *     косметика: горизонтальная полоса на 360px означает, что часть интерфейса
 *     физически недоступна — до неё не дотянуться, потому что вертикальный
 *     жест отдан странице.
 *  2. В мастере импорта на `sm`–`md` (640–1024) прокрутка одна — у тела модалки.
 *     Раньше двухколоночный режим шага «Анализ» включался уже с `sm`, и тело
 *     прокручивалось вместе с колонками: две полосы друг против друга.
 *
 * Ширины взяты по границам правил, а не «на глаз»: 360 — телефон, 768 —
 * планшет (там же компактные вкладки шапки), 1024 — порог `lg`, с которого
 * колонки получают свои прокрутки, 1440 — широкий десктоп.
 */

const VIEWPORTS = [
  { width: 360, height: 780 },
  { width: 768, height: 900 },
  { width: 1024, height: 800 },
  { width: 1440, height: 900 },
];

test('документ и мастер импорта не дают горизонтальной прокрутки', async ({ page }) => {
  await seedBook(page, IMPORT_BOOK);
  await gotoApp(page);

  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow, `горизонтальная прокрутка документа на ${viewport.width}px`).toBeLessThanOrEqual(1);
  }

  await openImport(page);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    const overflow = await importDialog(page).evaluate(
      element => element.scrollWidth - element.clientWidth
    );
    expect(overflow, `горизонтальная прокрутка мастера на ${viewport.width}px`).toBeLessThanOrEqual(1);
  }
});

test('на 768 в шаге «Анализ» прокручивается тело, а не колонки', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 900 });
  await seedBook(page, IMPORT_BOOK);
  await gotoApp(page);
  await openImport(page);

  // Двенадцать наборов: контент заведомо длиннее шага, значит есть что листать.
  await reachExternalAnalysis(page, 'Длинная рукопись.txt', bulkyManuscript(12), 'full');
  const dialog = importDialog(page);
  await expect(dialog.getByTestId('book-import-window')).toHaveCount(12);

  const list = dialog.getByTestId('book-import-analysis-list');
  const listMetrics = await list.evaluate(element => ({
    scroll: element.scrollHeight,
    client: element.clientHeight,
  }));
  expect(
    listMetrics.scroll,
    'на планшете список наборов не прокручивается сам — прокрутка общая'
  ).toBeLessThanOrEqual(listMetrics.client + 1);

  const body = dialog.getByTestId('modal-body');
  const bodyMetrics = await body.evaluate(element => ({
    scroll: element.scrollHeight,
    client: element.clientHeight,
  }));
  expect(bodyMetrics.client, 'у тела модалки должна быть высота').toBeGreaterThan(0);
  expect(bodyMetrics.scroll, 'тело — единственная поверхность со своей прокруткой').toBeGreaterThan(
    bodyMetrics.client
  );
});
