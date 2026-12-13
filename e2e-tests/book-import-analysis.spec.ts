import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook } from './fixtures/book';
import {
  IMPORT_BOOK,
  MANUSCRIPT,
  bulkyManuscript,
  importDialog,
  openImport,
  pasteAnswer,
  reachExternalAnalysis,
} from './fixtures/import';

/**
 * Шаг «Анализ» мастера импорта: наборы, панель работы и судьба замечаний.
 *
 * Две темы, и обе — про «один факт на одно место»:
 *
 *  1. **Панель не уезжает.** Тело модалки на этом шаге не прокручивается
 *     (`BookImportSession` → `sm:overflow-hidden`), прокрутка живёт в колонках
 *     (`AnalysisStep`: `sm:flex-1 sm:min-h-0`, тело — flex-колонка). Проверяется
 *     геометрией, а не глазами: тел — `scrollHeight <= clientHeight + 1`, список
 *     наборов — прокручивается сам, поле вставки — остаётся на месте после
 *     прокрутки списка до конца.
 *  2. **Замечания не тупик.** Отчёт аналитика уезжает в книгу заметками глав
 *     (`utils/bookImport/issuesToNotes.ts`), поэтому на шаге «Результат» стоит
 *     честная строка о доставке, а на «Готово» — счётчик в провенансе.
 *
 * Прогон идёт внешним каналом: он не требует ключа API и не ходит в сеть.
 */

const dialog = (page: Page) => importDialog(page);

/**
 * Ряд шагов импорта на узком экране прокручивается без полосы, поэтому край
 * помечается затуханием. Проверяем, что оно появляется только когда за кромкой
 * есть шаги, и что прокрутка действительно доступна.
 */
test('на телефоне скрытый край шагов импорта виден и доступен', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  await seedBook(page, IMPORT_BOOK);
  await gotoApp(page);
  await openImport(page);

  const scroller = dialog(page).getByTestId('book-import-steps-scroller');
  await expect(scroller).toBeVisible();
  const measured = await scroller.evaluate(element => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
  }));
  expect(measured.scrollWidth, 'шаги должны выходить за кромку').toBeGreaterThan(
    measured.clientWidth
  );

  const end = dialog(page).getByTestId('book-import-steps-edge-end');
  await expect(end).toBeVisible();
  await scroller.evaluate(element => {
    element.scrollLeft = element.scrollWidth;
  });
  await expect.poll(() => scroller.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  await expect(dialog(page).getByTestId('book-import-steps-edge-start')).toBeVisible();
  await expect(end).toHaveCount(0);
});

/**
 * Решение по замечаниям — авторское: по умолчанию «в книгу» (отчёт аналитика не
 * теряется молча), «Игнорировать» — осознанное исключение. Игнорированное
 * замечание остаётся видимым в разборе, но заметкой главы не становится, а
 * провенанс импорта честно считает **доставленные**.
 */
test('решение по замечаниям: игнорированное не уезжает в книгу', async ({ page }) => {
  await seedBook(page, IMPORT_BOOK);
  await gotoApp(page);
  await openImport(page);
  await reachExternalAnalysis(page, 'Тихий роман.txt', MANUSCRIPT);

  await pasteAnswer(
    page,
    JSON.stringify({
      chapterSummaries: [
        { number: 1, summary: 'Мария возвращается в город.' },
        { number: 2, summary: 'Разговор в конторе.' },
      ],
      issues: [
        {
          chapterNumber: 1,
          severity: 'logic',
          issue: 'Мария не помнит дорогу, хотя жила здесь.',
          suggestion: 'Уточнить, сколько лет она отсутствовала.',
        },
        {
          chapterNumber: 2,
          severity: 'continuity',
          issue: 'Хозяин ждёт этого дня дольше, чем знаком с Марией.',
          suggestion: 'Уточнить, когда они познакомились.',
        },
      ],
    })
  );

  // Наборы кончились — панель сама перешла на паспорт книги, а не осталась
  // висеть на последней главе.
  await expect(dialog(page).getByTestId('book-import-panel-title')).toContainText(
    'Паспорт книги'
  );

  await pasteAnswer(
    page,
    JSON.stringify({
      title: 'Тихий роман',
      genre: 'Драма',
      synopsis: 'Мария возвращается в город, из которого уехала десять лет назад.',
    })
  );

  const summary = dialog(page).getByTestId('book-import-issues-summary');
  await expect(summary.getByTestId('book-import-issue')).toHaveCount(2);
  await expect(summary.getByTestId('book-import-issues-to-book')).toContainText('2 из 2');

  // Игнорируем второе замечание: счётчик и подпись строки меняются на месте.
  await summary.getByTestId('book-import-issue').nth(1).getByTestId('book-import-issue-ignore').click();
  await expect(summary.getByTestId('book-import-issues-to-book')).toContainText('1 из 2');
  await expect(summary.getByTestId('book-import-issue').nth(1)).toHaveAttribute(
    'data-decision',
    'ignored'
  );

  await dialog(page).getByTestId('book-import-create').click();
  await expect(dialog(page).getByTestId('book-import-done')).toBeVisible();
  // Провенанс считает доставленные, а не найденные.
  await expect(dialog(page).getByTestId('book-import-done-issues')).toContainText('1');
});

test('наборы слева, свёрнутый промпт и автоприём вставки', async ({ page }) => {
  await seedBook(page, IMPORT_BOOK);
  await gotoApp(page);
  await openImport(page);

  // Полный режим и «толстая» глава: длинная глава идёт отдельным набором.
  await reachExternalAnalysis(page, 'Толстая книга.txt', bulkyManuscript(2), 'full');

  const windows = dialog(page).getByTestId('book-import-window');
  await expect(windows).toHaveCount(2);
  await expect(windows.nth(0)).toContainText('Глава 1');
  await expect(dialog(page).getByTestId('book-import-panel-title')).toHaveText('Глава 1');

  // Паспорт книги стоит первой строкой и виден сразу: раньше метаданные были
  // скрытым финальным шагом. До разбора наборов он честно подписан и объясняет,
  // чего не хватает, — но поле ответа не показывает.
  const meta = dialog(page).getByTestId('book-import-window-meta');
  await expect(meta).toContainText('Паспорт книги');
  await expect(meta).toContainText('ждёт разбора глав');
  await meta.click();
  await expect(dialog(page).getByTestId('book-import-panel-title')).toContainText(
    'Паспорт книги'
  );
  await expect(dialog(page).getByTestId('book-import-meta-blocked')).toContainText('0 из 2');
  await expect(dialog(page).getByTestId('book-import-external-response')).toHaveCount(0);
  await windows.nth(0).click();
  await expect(dialog(page).getByTestId('book-import-panel-title')).toHaveText('Глава 1');

  // Промпт — транспорт, а не контент: свёрнут, копируется без раскрытия.
  // Свёрнутость читаем по `aria-expanded`, а не по видимости `<pre>`:
  // `CollapsibleSection` держит тело смонтированным (`grid-rows-[0fr]` +
  // `overflow-hidden` у родителя), а собственный бокс `<pre>` при этом не пустой
  // — Playwright считает такой элемент видимым, и `toBeHidden` врал бы.
  const promptToggle = dialog(page).getByRole('button', { name: /Промпт главы 1/ });
  await expect(promptToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(dialog(page).getByTestId('book-import-external-copy')).toBeVisible();
  await promptToggle.click();
  await expect(promptToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(dialog(page).getByTestId('book-import-external-prompt')).toBeVisible();

  // Вставка принимает набор без нажатий: строка становится «готово».
  await pasteAnswer(
    page,
    JSON.stringify({ chapterSummaries: [{ number: 1, summary: 'Мария возвращается в город.' }] })
  );
  await expect(windows.nth(0)).toHaveAttribute('data-state', 'done');
  await expect(dialog(page).getByTestId('book-import-progress')).toContainText('разобрано 1 из 2');
  // Мастер сам переключает панель на следующий набор.
  await expect(dialog(page).getByTestId('book-import-panel-title')).toHaveText('Глава 2');
});

test('закрепление: тело модалки не скроллится, список наборов — скроллится', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await seedBook(page, IMPORT_BOOK);
  await gotoApp(page);
  await openImport(page);

  // Двенадцать глав длиннее бюджета набора: двенадцать наборов, список длиннее
  // шага — то есть проверить закрепление есть на чём.
  await reachExternalAnalysis(page, 'Длинная рукопись.txt', bulkyManuscript(12), 'full');
  await expect(dialog(page).getByTestId('book-import-window')).toHaveCount(12);

  const body = dialog(page).getByTestId('modal-body');
  const bodyMetrics = await body.evaluate(element => ({
    scroll: element.scrollHeight,
    client: element.clientHeight,
  }));
  expect(bodyMetrics.client, 'тело модалки должно иметь высоту').toBeGreaterThan(0);
  expect(bodyMetrics.scroll, 'тело не прокручивается на шаге «Анализ»').toBeLessThanOrEqual(
    bodyMetrics.client + 1
  );

  const list = dialog(page).getByTestId('book-import-analysis-list');
  const listMetrics = await list.evaluate(element => ({
    scroll: element.scrollHeight,
    client: element.clientHeight,
  }));
  expect(listMetrics.scroll, 'список наборов прокручивается сам').toBeGreaterThan(
    listMetrics.client
  );

  // Прокрутка списка до конца не уносит панель работы: промпт и поле вставки
  // остаются на месте.
  await list.evaluate(element => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(dialog(page).getByTestId('book-import-panel-title')).toBeInViewport();
  await expect(dialog(page).getByTestId('book-import-external-response')).toBeInViewport();
});

test('ответ по чужому набору: инлайн-отказ, данные не меняются', async ({ page }) => {
  await seedBook(page, IMPORT_BOOK);
  await gotoApp(page);
  await openImport(page);
  await reachExternalAnalysis(page, 'Тихий роман.txt', MANUSCRIPT);

  const wrong = JSON.stringify({ chapterSummaries: [{ number: 10, summary: 'Чужая глава' }] });
  await pasteAnswer(page, wrong);

  const error = dialog(page).getByTestId('book-import-analysis-error');
  await expect(error).toBeVisible();
  await expect(error).toContainText('другому набору');
  // Числа вместо общего «ответ не тот»: что пришло и что ждём.
  await expect(error).toContainText('В ответе глава 10');
  await expect(error).toContainText('ждём главы 1–2');

  // Набор остался неразобранным, вставленный текст — в поле: работа не потеряна.
  await expect(dialog(page).getByTestId('book-import-window').first()).toHaveAttribute(
    'data-state',
    'wait'
  );
  await expect(dialog(page).getByTestId('book-import-external-response')).toHaveValue(wrong);
});

test('замечания: счётчик в наборе, доставка на «Результате» и счётчик в провенансе', async ({ page }) => {
  await seedBook(page, IMPORT_BOOK);
  await gotoApp(page);
  await openImport(page);
  await reachExternalAnalysis(page, 'Тихий роман.txt', MANUSCRIPT);

  await pasteAnswer(
    page,
    JSON.stringify({
      chapterSummaries: [
        { number: 1, summary: 'Мария возвращается в город.' },
        { number: 2, summary: 'Разговор в конторе.' },
      ],
      issues: [
        {
          chapterNumber: 2,
          severity: 'continuity',
          issue: 'Хозяин ждёт этого дня дольше, чем знаком с Марией.',
          quote: 'он ждал этого дня дольше, чем готов был признать',
          suggestion: 'Уточнить, когда они познакомились.',
        },
      ],
    })
  );

  // Набор разобран, замечание посчитано в его строке.
  await expect(dialog(page).getByTestId('book-import-window').first()).toHaveAttribute(
    'data-state',
    'done'
  );
  await expect(dialog(page).getByTestId('book-import-window-issues')).toContainText('1 замечание');

  // Наборы кончились — ждём метаданные; после них замечания видны в сводке.
  await pasteAnswer(
    page,
    JSON.stringify({
      title: 'Тихий роман',
      genre: 'Драма',
      synopsis: 'Мария возвращается в город, из которого уехала десять лет назад.',
    })
  );

  const summary = dialog(page).getByTestId('book-import-issues-summary');
  await expect(summary).toBeVisible();
  await expect(summary).toContainText('1 замечание');
  await expect(summary).toContainText('Хозяин ждёт этого дня');
  await expect(summary).toContainText('нестыковка');

  // Единственное место, где автор узнаёт, что отчёт не пропадёт после закрытия.
  await expect(dialog(page).getByTestId('book-import-issues-delivery')).toContainText(
    'Переписать по замечаниям'
  );

  // Копирования правки больше нет: в разборе её некуда вставлять, у замечания
  // два решения — «В книгу» и «Игнорировать».
  await expect(dialog(page).getByTestId('book-import-issue-copy')).toHaveCount(0);
  await expect(summary.getByTestId('book-import-issues-to-book')).toContainText('1 из 1');
  await expect(summary.getByTestId('book-import-issue-to-book')).toHaveAttribute(
    'aria-pressed',
    'true'
  );

  // Запись книги: замечание уезжает заметкой главы, а не исчезает вместе с мастером.
  await dialog(page).getByTestId('book-import-create').click();
  const done = dialog(page).getByTestId('book-import-done');
  await expect(done).toBeVisible();
  await expect(dialog(page).getByTestId('book-import-done-issues')).toContainText('1');
});
