import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { openContextSection } from './fixtures/contextPanel';

const BOOK: BookFixture = {
  id: 'feedback-release-book',
  title: 'Тихий город',
  genre: 'Проза',
  synopsis: 'Проверка нового старта и редактора.',
  chapters: [
    {
      id: 'feedback-release-ch-1',
      number: 1,
      title: 'Глава 1',
      plan: '',
      content: 'Первая сцена. Вторая фраза.',
    },
  ],
};

test('быстрый старт создаёт книгу и открывает редактор с первой главой', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('app-tab-projects').click();
  await page.getByRole('button', { name: 'Создать книгу', exact: true }).click();
  await expect(page.getByTestId('create-book-dialog')).toBeVisible();
  await page.getByTestId('quick-start-title').fill('Новый тихий город');
  await page.getByTestId('quick-start-submit').click();

  const editor = page.getByTestId('chapter-rich-editor');
  await expect(editor).toBeVisible();
  await expect(page.getByTestId('chapter-title-field')).toHaveValue('Глава 1');
  // Быстрый старт — контур «Я пишу сам»: не просим ключ на входе, не зовём
  // в отсутствующие этапы и не показываем вопрос о мире при уходе.
  await expect(page.getByTestId('action-bar-menu')).toBeVisible();
  // Авторская строка минимальна: без чипсов ИИ и непрерывной генерации.
  await expect(page.getByTestId('action-bar-continuous')).toHaveCount(0);
  await expect(page.getByTestId('action-bar-chat')).toHaveCount(0);
  await expect(page.getByTestId('workspace-onboarding')).toContainText('просто начните писать');
  await expect(page.getByTestId('workspace-onboarding')).not.toContainText('Ввести ключ');
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'Ключ API' })).toHaveCount(0);

  await editor.click();
  await page.keyboard.type('Первый текст новой книги.');
  await expect(editor).toContainText('Первый текст новой книги.');

  await page.getByTestId('app-tab-projects').click();
  await expect(page.getByTestId('world-impact-confirm')).toHaveCount(0);
  await expect(page.getByTestId('app-tab-projects').first()).toHaveAttribute('aria-current', 'page');

  // Метрики карточки не обрезают объём на 1440×900 и на телефоне.
  const volume = page.locator('[data-testid^="project-volume-"]').first();
  await expect(volume).toBeVisible();
  await expect(volume).toContainText('а.л.');
  const fits = await volume.evaluate(el => el.scrollWidth <= el.clientWidth + 1);
  expect(fits).toBe(true);
});

test('быстрый старт на телефоне: тост о ключе не перекрывает нижние вкладки', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  // Сессия сида открывает рабочую зону; уходим в «Книги» через нижнее «Ещё».
  await page.getByTestId('mobile-tab-more').click();
  await expect(page.getByTestId('mobile-more-sheet')).toBeVisible();
  await page.getByTestId('mobile-more-section-projects').click();
  await page.getByRole('button', { name: 'Создать книгу', exact: true }).click();
  await expect(page.getByTestId('create-book-dialog')).toBeVisible();
  await page.getByTestId('quick-start-title').fill('Книга с телефона');
  await page.getByTestId('quick-start-submit').click();
  // Уводим курсор с нижней части листа: иначе он остаётся над тостом и
  // Sonner ставит автоскрытие на паузу.
  await page.mouse.move(8, 8);
  await page.getByTestId('chapter-rich-editor').waitFor({ state: 'visible', timeout: 15_000 });

  await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'Ключ API' })).toHaveCount(0);
  await expect(page.getByTestId('workspace-onboarding')).toContainText('просто начните писать');
  // «Ещё» открывает лист разделов, а не упирается в невидимый тост поверх панели.
  await page.getByTestId('mobile-tab-more').click();
  await expect(page.getByTestId('mobile-more-sheet')).toBeVisible();
  await expect(page.getByTestId('mobile-more-section-analytics')).toBeVisible();
});

test('на телефоне общий тост стоит над нижней панелью и не блокирует «Ещё»', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  const toast = page.locator('[data-sonner-toast]').filter({ hasText: 'Ключ API' });
  await expect(toast).toBeVisible();

  // Тост въезжает снизу анимацией ~0.4 с: ждём, пока он встанет над панелью.
  await expect
    .poll(async () =>
      toast.evaluate(element => {
        const bar = document.querySelector(
          '[data-testid="mobile-tab-bar"]'
        ) as HTMLElement | null;
        if (!bar) return -Infinity;
        return bar.getBoundingClientRect().top - element.getBoundingClientRect().bottom;
      })
    )
    .toBeGreaterThan(0);

  // Кнопка «Ещё» под тостом остаётся нажимаемой.
  await page.getByTestId('mobile-tab-more').click();
  await expect(page.getByTestId('mobile-more-sheet')).toBeVisible();
});

test('мастер импорта называет все поддерживаемые форматы, включая DOC, ODT и PDF', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await page.getByTestId('header-profile-menu').click();
  await page.getByTestId('header-book-import').click();
  const dialog = page.getByRole('dialog', { name: 'Загрузить рукопись' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('DOCX, DOC, ODT и PDF');
});

test('раздел «Сцены» показывает сцены, добавляет и объединяет их', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, {
    ...BOOK,
    chapters: [
      {
        ...BOOK.chapters[0],
        content: 'Первая сцена.\n\n* * *\n\nВторая сцена.',
      },
    ],
  });
  await gotoApp(page);

  await openContextSection(page, 'Сцены');
  await expect(page.getByTestId('scenes-section')).toBeVisible();
  await expect(page.getByTestId('scene-row-0')).toBeVisible();
  await expect(page.getByTestId('scene-row-1')).toBeVisible();

  await page.getByTestId('scene-add').click();
  await expect(page.getByTestId('scene-row-2')).toBeVisible();

  await page.getByTestId('scene-merge-0').click();
  await expect(page.getByTestId('scene-row-0')).toContainText('Первая сцена.');
});

test('единая панель заметок показывает сноску и комментарий рядом', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, {
    ...BOOK,
    chapters: [
      {
        ...BOOK.chapters[0],
        content: 'Первая сцена[^1]. Вторая фраза.\n\n[^1]: тихая мысль',
        reviewComments: [
          {
            id: 'rc-note-1',
            quote: 'Вторая фраза.',
            start: 22,
            end: 35,
            severity: 'P2',
            status: 'open',
            source: 'author',
            text: 'Поправить ритм',
            createdAt: 1,
          },
        ],
      },
    ],
  });
  await gotoApp(page);

  const panel = page.getByTestId('footnotes-panel');
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId('note-footnote-1')).toContainText('Первая сцена');
  await expect(panel.getByTestId('footnote-note-1')).toHaveValue('тихая мысль');
  const comment = panel.getByTestId('chapter-comment-rc-note-1');
  await expect(comment).toContainText('Поправить ритм');
  await expect(comment).toContainText('Вторая фраза.');
  await expect(panel.getByTestId('note-comment-rc-note-1')).toHaveValue('Поправить ритм');
});

test('из карточки книги открывается экспорт рецензионной копии', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await page.getByTestId('app-tab-projects').click();

  await page.getByTestId(`project-export-${BOOK.id}`).click();
  await page.getByTestId(`project-send-review-${BOOK.id}`).click();
  const dialog = page.getByRole('dialog', { name: 'Отправить на рецензию' });
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('review-export-confirm')).toBeVisible();
  // Нижняя полоса действий одна на весь диалог: кнопка лежит прямо в ней
  // (её родитель — сосед тела внутри `role=dialog`), а не во вложенном футере,
  // который обрывал фон и границу по ширине кнопок.
  const geometry = await page.getByTestId('review-export-confirm').evaluate(button => {
    const footer = button.parentElement as HTMLElement;
    const dialog = button.closest('[role="dialog"]') as HTMLElement;
    return {
      footerDirectChildOfDialog: footer.parentElement === dialog,
      // clientWidth не зависит от анимации масштаба открытия диалога.
      widthDiff: Math.abs(footer.clientWidth - dialog.clientWidth),
      border: Number.parseFloat(getComputedStyle(footer).borderTopWidth),
    };
  });
  expect(geometry.footerDirectChildOfDialog).toBe(true);
  expect(geometry.border).toBeGreaterThan(0);
  expect(geometry.widthDiff).toBeLessThanOrEqual(2);
});
