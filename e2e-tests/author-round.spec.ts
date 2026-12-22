import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Авторский раунд: сворачивание общей панели по активному значку, шапка
 * заметок без обрезки, один способ свернуть чат, цели в понятных форматах и
 * слияние графа с движением в «Мире → Сюжет».
 */

const BOOK: BookFixture = {
  id: 'author-round-book',
  title: 'Тихий берег',
  genre: 'Проза',
  synopsis: 'Книга для проверки авторского интерфейса.',
  chapters: [
    {
      id: 'ar-ch-1',
      number: 1,
      title: 'Пролог',
      plan: '',
      content: 'Первый абзац[^1].\n\n[^1]: тихая сноска',
    },
    { id: 'ar-ch-2', number: 2, title: 'Вторая глава', plan: '', content: 'Второй абзац.' },
  ],
};

async function expectInsidePanel(page: Page, panelTestId: string, childTestId: string) {
  const panel = await page.getByTestId(panelTestId).boundingBox();
  const child = await page.getByTestId(childTestId).boundingBox();
  expect(panel, `${panelTestId} должен быть виден`).not.toBeNull();
  expect(child, `${childTestId} должен быть виден`).not.toBeNull();
  expect(child!.x).toBeGreaterThanOrEqual(panel!.x - 1);
  expect(child!.x + child!.width).toBeLessThanOrEqual(panel!.x + panel!.width + 1);
  expect(child!.y).toBeGreaterThanOrEqual(panel!.y - 1);
  expect(child!.y + child!.height).toBeLessThanOrEqual(panel!.y + panel!.height + 1);
}

test('клик по активным «Главам» сворачивает левую панель до рейла', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await expect(page.getByTestId('chapter-tree-column')).toBeVisible();
  await page.getByTestId('workspace-rail-chapters').click();
  await expect(page.getByTestId('chapter-tree-column')).toHaveCount(0);
  await expect(page.getByTestId('workspace-sidebar-expand')).toBeVisible();

  // Повторный клик по тому же значку разворачивает панель обратно.
  await page.getByTestId('workspace-rail-chapters').click();
  await expect(page.getByTestId('chapter-tree-column')).toBeVisible();
  await expect(page.getByTestId('workspace-rail-chapters')).toHaveAttribute('aria-pressed', 'true');

  // То же правило для раздела контекста: активный значок закрывает колонку.
  await page.getByTestId('context-rail-plan').click();
  await expect(page.getByTestId('context-section-column')).toBeVisible();
  await page.getByTestId('context-rail-plan').click();
  await expect(page.getByTestId('context-section-column')).toHaveCount(0);
});

test('инструменты правки встроены в верхнюю строку и видны целиком на 1440', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const bar = await page.getByTestId('action-bar').boundingBox();
  const toolbar = page.getByTestId('format-toolbar');
  await expect(toolbar).toHaveAttribute('data-variant', 'bar');
  await expect(page.getByTestId('action-bar-editor-tools')).toBeVisible();

  const tools = ['bold', 'italic', 'underline', 'quote', 'list', 'system', 'scene', 'footnote'];
  for (const id of tools) {
    await expect(page.getByTestId(`editor-format-${id}`)).toBeVisible();
  }
  await expect(page.getByTestId('editor-add-note')).toBeVisible();
  await expect(page.getByTestId('editor-insert-image')).toBeVisible();
  await expect(page.getByTestId('editor-epigraph')).toBeVisible();

  // Кнопки не вылезают за строку действий и не прячутся в горизонтальный скролл.
  const overflow = await toolbar.evaluate(
    el => (el as HTMLElement).scrollWidth - (el as HTMLElement).clientWidth
  );
  expect(overflow).toBeLessThanOrEqual(1);
  const last = await page.getByTestId('editor-epigraph').boundingBox();
  expect(bar).not.toBeNull();
  expect(last).not.toBeNull();
  expect(last!.x + last!.width).toBeLessThanOrEqual(bar!.x + bar!.width + 1);
});

test('шапка заметок не обрезается, крестик внутри панели, горизонтального скролла нет', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  for (const width of [1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByTestId('footnotes-panel')).toBeVisible();
    await expectInsidePanel(page, 'footnotes-panel', 'notes-close');
    await expectInsidePanel(page, 'footnotes-panel', 'notes-add');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(1);
  }
});

test('у встроенного чата нет второй кнопки сворачивания в шапке', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    const ok = () => Promise.resolve({ ok: true });
    const bridge = {
      isDesktop: true,
      openChat: () => ok(),
      chat: {
        open: () => ok(),
        openCustom: () => ok(),
        close: () => undefined,
        navigate: () => ok(),
        environment: () => Promise.resolve(null),
        profiles: () => Promise.resolve([]),
        forget: () => ok(),
        forgetAll: () => ok(),
        openExternal: () => ok(),
        setBounds: () => undefined,
        hide: () => undefined,
        action: () => undefined,
        onState: () => undefined,
      },
    };
    (window as unknown as { orihalkDesktop: unknown }).orihalkDesktop = bridge;
  });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('action-bar-chat').click();
  const panel = page.getByTestId('embedded-chat-panel');
  await expect(panel).toBeVisible();
  // В шапке чата остаётся только «Закрыть»; сворачивание — левая кнопка строки действий.
  await expect(panel.getByRole('button', { name: 'Свернуть панель' })).toHaveCount(0);
  await expect(panel.getByTestId('embedded-chat-close')).toBeVisible();
  await page.getByTestId('action-bar-chat').click();
  await expect(panel).toHaveCount(0);
});

test('цели: темп в день, неделя, срок и публикационный фрагмент по главам', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('header-profile-menu').click();
  await page.getByTestId('header-calendar-goals').click();
  const dialog = page.getByRole('dialog', { name: 'Календарь и цели' });
  await expect(dialog).toBeVisible();

  // «1 а.л. в день»: подвкладка режима вместо выпадающего списка.
  await dialog.getByTestId('goal-mode-writing-daily').click();
  await expect(dialog.getByTestId('goal-mode-writing-daily')).toHaveAttribute('aria-checked', 'true');
  await dialog.getByTestId('goals-writing-input').fill('1');
  await dialog.getByTestId('save-writing-goal').click();
  await expect(dialog.getByTestId('clear-writing-goal')).toBeVisible();
  await expect(dialog.getByTestId('calendar-day-panel')).toContainText(/цель на день/i);

  // Ручная корректировка дня сохраняется.
  const dayInput = dialog.getByTestId('calendar-day-target-input');
  await expect(dayInput).toBeVisible();
  await dayInput.fill('2');
  await dialog.getByTestId('calendar-day-target-save').click();
  await expect(dialog.getByTestId('calendar-day-panel')).toContainText('своя');
  await expect(dayInput).toHaveValue('2');

  // «1 а.л. в неделю».
  await dialog.getByTestId('goal-mode-writing-weekly').click();
  await dialog.getByTestId('goals-writing-input').fill('1');
  await dialog.getByTestId('save-writing-goal').click();
  await expect(dialog.getByTestId('calendar-day-panel')).toContainText(/цель на день/i);

  // «Закончить к дате» с календарным расчётом.
  await dialog.getByTestId('goal-mode-writing-deadline').click();
  await dialog.getByTestId('goals-writing-input').fill('10');
  const deadline = await page.evaluate(() => {
    const date = new Date();
    date.setDate(date.getDate() + 21);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
      date.getDate()
    ).padStart(2, '0')}`;
  });
  await dialog.getByTestId('goal-deadline-writing').fill(deadline);
  await dialog.getByTestId('save-writing-goal').click();
  await expect(dialog.getByTestId('goal-deadline-summary')).toBeVisible();
  await expect(dialog.getByTestId('goal-deadline-summary')).toContainText('Рабочих дней до срока');

  // Публикационный фрагмент: вся книга или выбранные главы, свой темп и правка дня.
  await dialog.getByTestId('publication-scope-selected').click();
  await expect(dialog.getByTestId('publication-chapters')).toBeVisible();
  await dialog.getByTestId('publication-chapter-ar-ch-1').check();
  await dialog.getByTestId('goal-mode-publication-daily').click();
  await dialog.getByTestId('goals-publication-input').fill('0,5');
  await dialog.getByTestId('save-publication-goal').click();
  await expect(dialog.getByTestId('clear-publication-goal')).toBeVisible();

  // Подвкладка календаря переключает цель, и ручная правка дня доступна фрагменту.
  await dialog.getByTestId('calendar-goal-publication').click();
  await expect(dialog.getByTestId('calendar-goal-publication')).toHaveAttribute(
    'aria-selected',
    'true'
  );
  await expect(dialog.getByTestId('calendar-day-panel')).toContainText(/цель на день/i);
  const publicationDayInput = dialog.getByTestId('calendar-day-target-input');
  await publicationDayInput.fill('0,25');
  await dialog.getByTestId('calendar-day-target-save').click();
  await expect(dialog.getByTestId('calendar-day-panel')).toContainText('своя');
  await expect(publicationDayInput).toHaveValue('0,25');
  await dialog.getByTestId('calendar-goal-writing').click();

  // Сохранённые режимы и выбранные главы переживают перезагрузку.
  await gotoApp(page);
  await page.getByTestId('header-profile-menu').click();
  await page.getByTestId('header-calendar-goals').click();
  const reopened = page.getByRole('dialog', { name: 'Календарь и цели' });
  await expect(reopened.getByTestId('goal-mode-writing-deadline')).toHaveAttribute(
    'aria-checked',
    'true'
  );
  await expect(reopened.getByTestId('goal-deadline-writing')).toHaveValue(deadline);
  await expect(reopened.getByTestId('publication-scope-selected')).toHaveAttribute(
    'aria-checked',
    'true'
  );
  await expect(reopened.getByTestId('publication-chapter-ar-ch-1')).toBeChecked();
});

test('«Мир → Сюжет»: подвкладки «Граф» и «Сцены» без длинного описания', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('app-nav-desktop').getByTestId('app-tab-bible').click();
  await page.getByRole('tab', { name: 'Сюжет', exact: true }).click();
  const section = page.getByTestId('story-movement-tab');
  await expect(section).toBeVisible();
  await expect(section.getByTestId('story-view-graph')).toBeVisible();
  await expect(section.getByTestId('story-view-scenes')).toHaveAttribute('aria-selected', 'true');
  // Сцены по умолчанию и короткая подсказка вместо простыни.
  await expect(section).toContainText('Перетаскивайте элементы мира на сцены');
  await section.getByTestId('story-view-graph').click();
  await expect(section.getByTestId('narrative-node')).toHaveCount(2);
});
