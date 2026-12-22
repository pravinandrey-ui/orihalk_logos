import { test, expect } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { readIndexedDbValue } from './fixtures/storage';
import { STORAGE_KEYS } from '../src/utils/storageKeys';

/**
 * Бейдж причин под строкой действий — один вход, три выхода из него.
 *
 * Бейдж называет причину **открытой главы**, а не «N причин по книге». Гасят его
 * два независимых тумблера с общим состоянием: `✕` на самом бейдже (то же, что
 * пункт «Не уведомлять о причинах этой главы» в меню «…») и тумблер книги в
 * «Настройках → Интерфейс». Реестр причин в «Аналитике» тумблеры не отключают.
 *
 * Книга без стиля и брифа даёт заведомо больше одной причины, поэтому первая
 * (самая приоритетная) — «Стиль не задан», а остальные собраны в `· +N`.
 *
 * Уместность — отдельное правило (`utils/issueRelevance.ts`): пока книга не
 * начата, советов про бриф, стиль и план нет вовсе. Реестр в «Аналитике» при
 * этом остаётся полным.
 */

/**
 * Тот же силуэт книги, что и в `analytics.spec.ts`: жанр намеренно не сводится к
 * канону, иначе миграция восстановит `selectedGenres` и причина «Стиль не задан»
 * исчезнет.
 *
 * Провенанс прогона «Текста» в первой главе — признак «книга начата»: бейдж
 * советует бриф и стиль только пишущейся книге (`utils/issueRelevance.ts`).
 */
const PROSE_RUN = {
  textUpdatedAt: Date.UTC(2025, 0, 1),
  stages: [
    {
      agentId: 'writer',
      kind: 'prose' as const,
      channel: 'api' as const,
      finishedAt: Date.UTC(2025, 0, 1),
      meta: {
        provider: 'deepseek',
        model: 'deepseek-chat',
        promptOverride: false,
        promptVersion: 1,
      },
    },
  ],
};

const BOOK: BookFixture = {
  id: 'book-issue-notify',
  title: 'Соляной журнал',
  genre: 'Заметки',
  synopsis: 'Смотритель маяка ведёт журнал пропавших лодок.',
  chapters: [
    {
      id: 'notify-chapter-1',
      number: 1,
      title: 'Ночная смена',
      content: 'Маяк включился сам. Виктор стоял на причале и слушал, как волна бьёт в сваи.',
      run: PROSE_RUN,
    },
    {
      id: 'notify-chapter-2',
      number: 2,
      title: 'Пустой причал',
      content: 'Утром на причале не было ни одной лодки. Только соль и следы босых ног.',
    },
  ],
};

test('у импортированной книги нет замечаний «плана нет»', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, {
    ...BOOK,
    id: 'book-imported-issues',
    chapters: [
      {
        id: 'imported-ch-1',
        number: 1,
        title: 'Глава первая',
        content: 'Маяк включился сам. Виктор стоял на причале и слушал, как волна бьёт в сваи.',
      },
      {
        id: 'imported-ch-2',
        number: 2,
        title: 'Глава вторая',
        content: 'Утром на причале не было ни одной лодки. Только соль и следы босых ног.',
      },
    ],
    importSource: {
      format: 'fb2',
      fileName: 'imported.fb2',
      bytes: 1000,
      importedAt: Date.UTC(2025, 0, 1),
      mode: 'fast',
      channel: 'heuristic',
      chaptersAnalyzed: 0,
      chapterCount: 2,
    },
  });
  await gotoApp(page);

  const badge = page.getByTestId('workspace-issues-badge');
  if (await badge.count()) {
    await expect(badge).not.toContainText('плана нет');
  }
});

test('только начал печатать главу — бейджа нет вовсе', async ({ page }) => {
  await seedBook(page, {
    id: 'book-issue-notify-fresh',
    title: 'Черновик',
    genre: 'Заметки',
    synopsis: 'Пара строк без плана, стиля и брифа.',
    chapters: [
      {
        id: 'fresh-chapter-1',
        number: 1,
        title: 'Черновик',
        content: 'Она открыла дверь. За ней была темнота.',
      },
    ],
  });
  await gotoApp(page);

  // Ни брифа, ни стиля, ни плана у книги нет — но она ещё не начата, поэтому
  // советовать нечего: бейдж не показывается.
  await expect(page.getByTestId('workspace-issues-badge')).toHaveCount(0);
});

test('бейдж называет причину открытой главы, а не их число', async ({ page }) => {
  await seedBook(page, BOOK);
  await gotoApp(page);

  const badge = page.getByTestId('workspace-issues-badge');
  await expect(badge).toBeVisible();
  await expect(badge).toContainText('Стиль не задан');
  // Остальные причины не прячутся — они собраны в счётчик «· +N».
  await expect(badge).toContainText(/· \+\d+/);

  // Чипсы полосы — одна высота 28px (`STRIP_CHIP` в `workspaceChrome.ts`):
  // бейдж причин не выбивается из линии прогресса прогона.
  const chip = badge.locator('xpath=..');
  const chipBox = await chip.boundingBox();
  expect(chipBox).not.toBeNull();
  expect(chipBox!.height).toBe(28);
});

test('клик по бейджу открывает «Причины уведомлений», а не скрытую Аналитику', async ({ page }) => {
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Причины уведомлений открываются диалогом поверх зоны письма; полный раздел «Аналитика»
  // доступен всегда и открывается из подвала диалога.
  await page.getByTestId('workspace-issues-badge').click();

  const dialog = page.getByTestId('book-issues-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('book-issues-list')).toContainText('Стиль не задан');
  await expect(dialog.getByTestId('book-issues-open-analytics')).toBeVisible();

  await dialog.getByTestId('book-issues-close').click();
  await expect(dialog).toBeHidden();
});

test('«Игнорировать всё» убирает причины из бейджа, а «Вернуть» их возвращает', async ({
  page,
}) => {
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('workspace-issues-badge').click();
  const dialog = page.getByTestId('book-issues-dialog');
  await expect(dialog).toBeVisible();

  // Игнор живёт в книге, поэтому «Игнорировать всё» — не тупик: переключатель в
  // шапке показывает игнорированные, а в строке есть «Вернуть».
  await dialog.getByTestId('book-issues-ignore-all').click();
  await expect(dialog.getByTestId('book-issues-toggle-ignored')).toContainText(
    'Показать игнорированные'
  );
  await dialog.getByTestId('book-issues-toggle-ignored').click();
  await expect(dialog.getByTestId('book-issues-list')).toContainText('Стиль не задан');

  // Возвращаем именно стиль: «первая строка» могла оказаться другой причиной,
  // и тест проверял бы не тот сценарий. Код причины — стабильный якорь.
  const styleRow = dialog.locator('[data-issue-code="no-style"]');
  await expect(styleRow).toBeVisible();
  await styleRow.getByTestId('book-issue-restore').click();
  await dialog.getByTestId('book-issues-close').click();

  // Причина вернулась в бейдж: рабочая зона снова называет её сама.
  await expect(page.getByTestId('workspace-issues-badge')).toBeVisible();
  await expect(page.getByTestId('workspace-issues-badge')).toContainText('Стиль не задан');
});

test('`✕` гасит бейдж, и после перезагрузки глава остаётся отключённой', async ({ page }) => {
  await seedBook(page, BOOK);
  await gotoApp(page);

  await expect(page.getByTestId('workspace-issues-badge')).toBeVisible();
  await page.getByTestId('issue-notify-dismiss').click();
  await expect(page.getByTestId('workspace-issues-badge')).toHaveCount(0);

  // Запись в хранилище отложенная (in-memory кэш → драйвер по дебаунсу):
  // дожидаемся самого значения в IndexedDB, иначе reload прочитает старое.
  await expect
    .poll(() => readIndexedDbValue(page, STORAGE_KEYS.notifyPrefs), { timeout: 15_000 })
    .toContain('notify-chapter-1');

  await page.reload();
  await expect(page.getByTestId('boot-splash')).toHaveCount(0, { timeout: 30_000 });

  // Галочка в меню «…» читает то же предпочтение, поэтому она — честное
  // доказательство, что состояние пережило перезагрузку.
  await page.getByTestId('action-bar-menu').click();
  await expect(page.getByTestId('action-bar-issue-notify-chapter')).toHaveAttribute(
    'aria-checked',
    'true'
  );
  await expect(page.getByTestId('workspace-issues-badge')).toHaveCount(0);
});

test('меню «…» показывает то же состояние и возвращает бейдж', async ({ page }) => {
  await seedBook(page, BOOK);
  await gotoApp(page);

  const badge = page.getByTestId('workspace-issues-badge');
  await expect(badge).toBeVisible();

  // Пункт-переключатель: снятая галочка — бейдж есть.
  await page.getByTestId('action-bar-menu').click();
  const chapterToggle = page.getByTestId('action-bar-issue-notify-chapter');
  await expect(chapterToggle).toHaveAttribute('aria-checked', 'false');

  // Выбор пункта закрывает меню: дожидаемся, пока оно действительно уйдёт,
  // иначе следующий клик по «…» приходится на закрывающуюся анимацию.
  await chapterToggle.click();
  await expect(page.getByTestId('action-bar-issue-notify-chapter')).toHaveCount(0);
  await expect(badge).toHaveCount(0);

  // Возвращаем — бейдж снова на месте: тумблер гасил только уведомление.
  await page.getByTestId('action-bar-menu').click();
  await expect(page.getByTestId('action-bar-issue-notify-chapter')).toHaveAttribute(
    'aria-checked',
    'true'
  );
  await page.getByTestId('action-bar-issue-notify-chapter').click();
  await expect(badge).toBeVisible();
});

test('тумблер книги в «Настройках → Интерфейс» скрывает бейдж для всей книги', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await expect(page.getByTestId('workspace-issues-badge')).toBeVisible();

  await page.getByTestId('app-tab-settings').click();
  await page.getByTestId('settings-interface-tab-notify').click();
  await expect(page.getByTestId('issue-notify-settings')).toBeVisible();

  const bookToggle = page.getByTestId('issue-notify-book-toggle');
  await bookToggle.click();
  await expect(bookToggle).toHaveAttribute('aria-checked', 'true');

  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Текст', exact: true })
    .click();
  await expect(page.getByTestId('workspace-issues-badge')).toHaveCount(0);

  // Обратно: скрывал именно тумблер книги, а не пропавшие причины.
  await page.getByTestId('app-tab-settings').click();
  await page.getByTestId('settings-interface-tab-notify').click();
  await page.getByTestId('issue-notify-book-toggle').click();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Текст', exact: true })
    .click();
  await expect(page.getByTestId('workspace-issues-badge')).toBeVisible();
});
