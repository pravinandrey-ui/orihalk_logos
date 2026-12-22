import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { seedEditorPrefs } from './fixtures/editor';

const BOOK: BookFixture = {
  id: 'interface-round-book',
  title: 'Тихая мастерская',
  genre: 'Проза',
  synopsis: 'Книга для проверки спокойного авторского интерфейса.',
  chapters: [
    {
      id: 'interface-round-ch-1',
      number: 1,
      title: 'Начало',
      plan: 'Вводная сцена.',
      content: 'Первая сцена. Вторая фраза.',
    },
  ],
};

test('старый профиль видит обновлённый опрос, ответы применяются', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    window.localStorage.setItem(
      'orichalc.onboardingSurvey',
      JSON.stringify({ done: true, mode: 'self' })
    );
  });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const survey = page.getByTestId('onboarding-survey');
  await expect(survey).toBeVisible();
  await page.getByTestId('survey-mode-self').click();
  await page.getByTestId('survey-form-novel').click();
  await page.getByTestId('survey-complexity-light').click();
  await page.getByTestId('survey-theme-paper').click();
  await page.getByTestId('survey-font-georgia').click();
  await page.getByTestId('survey-size-20').click();
  await page.getByTestId('survey-leading-2').click();
  await page.getByTestId('survey-start').click();

  await expect(survey).toHaveCount(0);
  await expect
    .poll(async () => page.evaluate(() => document.documentElement.dataset.theme))
    .toBe('paper');
  await expect
    .poll(async () =>
      page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--editor-font-size').trim())
    )
    .toBe('1.25rem');
  await expect
    .poll(async () =>
      page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--editor-line-height').trim())
    )
    .toBe('2');

  await page.getByTestId('app-tab-settings').click();
  await expect(page.getByTestId('settings-complexity')).toBeVisible();
  await expect(page.getByTestId('interface-complexity-light')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('settings-nav-service')).toHaveCount(0);
  await expect(page.getByTestId('settings-nav-advanced')).toHaveCount(0);
  await expect(page.getByTestId('settings-nav-errors')).toHaveCount(0);
  await expect(page.getByTestId('settings-nav-about')).toHaveCount(0);
});

test('лёгкий режим: тихое рабочее место, широкий текст, нет пустых заметок и ИИ', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('app-tab-settings').click();
  await page.getByTestId('interface-complexity-light').click();
  await page.getByTestId('app-nav-desktop').getByTestId('app-tab-workspace').click();

  // Авторская строка без ИИ: меню «…» остаётся, чипсов запуска нет.
  await expect(page.getByTestId('action-bar-menu')).toBeVisible();
  await expect(page.getByTestId('action-bar-continuous')).toHaveCount(0);
  await expect(page.getByTestId('action-bar-chat')).toHaveCount(0);

  // В левой панели только авторские разделы: сцены и план.
  const rail = page.getByTestId('context-rail-sections');
  await expect(rail.getByTestId('context-rail-scenes')).toBeVisible();
  await expect(rail.getByTestId('context-rail-plan')).toBeVisible();
  await expect(rail.getByTestId('context-rail-brief')).toHaveCount(0);
  await expect(rail.getByTestId('context-rail-style')).toHaveCount(0);
  await expect(rail.getByTestId('context-rail-ideas')).toHaveCount(0);
  await expect(rail.getByTestId('context-rail-finale')).toHaveCount(0);

  // Текстовая колонка шире прежних 840px и не резервирует пустую колонку заметок.
  const column = await page.getByTestId('chapter-editor-column').boundingBox();
  expect(column).not.toBeNull();
  expect(column!.width).toBeGreaterThan(900);
  await expect(page.getByTestId('footnotes-panel')).toHaveCount(0);
  await expect(page.getByTestId('notes-toggle')).toHaveCount(0);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  );
  expect(overflow).toBeLessThanOrEqual(1);

  // В «Разборе» остаются только авторские метрики, без токенов и ИИ-расхода.
  await page.getByTestId('app-nav-desktop').getByTestId('app-tab-analytics').click();
  await expect(page.getByTestId('analytics-pace')).toBeVisible();
  await expect(page.getByTestId('analytics-volume')).toBeVisible();
  await expect(page.getByTestId('analytics-spend')).toHaveCount(0);
  await expect(page.getByText('Расход ИИ')).toHaveCount(0);
  await expect(page.getByText('Токены', { exact: false })).toHaveCount(0);

  // В настройках сложность возвращается, а ИИ-разделы не появляются без подключения.
  await page.getByTestId('app-tab-settings').click();
  await expect(page.getByTestId('settings-nav-service')).toHaveCount(0);
  await expect(page.getByTestId('settings-nav-about')).toHaveCount(0);
  await page.getByTestId('interface-complexity-standard').click();
  await expect(page.getByTestId('settings-nav-service')).toBeVisible();
  await expect(page.getByTestId('settings-nav-advanced')).toHaveCount(0);
  await expect(page.getByTestId('settings-nav-about')).toHaveCount(0);
});

test('панель заметок сама скрывается, когда удалена последняя сноска', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, {
    ...BOOK,
    chapters: [
      {
        ...BOOK.chapters[0],
        content: 'Первая сцена[^1]. Вторая фраза.\n\n[^1]: тихая мысль',
      },
    ],
  });
  await gotoApp(page);

  const panel = page.getByTestId('footnotes-panel');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('Заметки');
  await expect(page.getByTestId('footnote-note-1')).toHaveValue('тихая мысль');

  await page.getByTestId('footnote-remove-1').click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByTestId('notes-toggle')).toHaveCount(0);
});

test('сцены переносятся между главами из дерева и видны на доске движения', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, {
    ...BOOK,
    id: 'scenes-move-book',
    chapters: [
      {
        id: 'scenes-ch-1',
        number: 1,
        title: 'Первая глава',
        plan: '',
        content: 'Первая сцена.\n\n* * *\n\nВторая сцена.',
      },
      {
        id: 'scenes-ch-2',
        number: 2,
        title: 'Вторая глава',
        plan: '',
        content: 'Третья сцена.',
      },
    ],
  });
  await gotoApp(page);

  // Раскрываем сцены первой главы.
  await page.getByRole('button', { name: 'Детали главы' }).first().click();
  await expect(page.getByTestId('chapter-tree-scene-scenes-ch-1-0')).toContainText('Первая сцена.');
  await expect(page.getByTestId('chapter-tree-scene-scenes-ch-1-1')).toContainText('Вторая сцена.');

  // Переносим первую сцену в начало второй главы через меню «⋯» (клавиатура/телефон).
  await page.getByTestId('scene-move-menu').first().locator('summary').click();
  await page.getByTestId('scene-move-to-scenes-ch-2-0-start').click();

  await expect(page.getByTestId('chapter-tree-scene-scenes-ch-1-0')).toContainText('Вторая сцена.');
  await expect(page.getByTestId('chapter-tree-scene-scenes-ch-1-1')).toHaveCount(0);

  // Раскрываем вторую главу: перенесённая сцена стоит перед её текстом.
  await page.getByRole('button', { name: 'Детали главы' }).nth(1).click();
  await expect(page.getByTestId('chapter-tree-scene-scenes-ch-2-0')).toContainText('Первая сцена.');
  await expect(page.getByTestId('chapter-tree-scene-scenes-ch-2-1')).toContainText('Третья сцена.');

  // Доска «Движение» читает тот же текст глав и показывает новый порядок.
  await page.getByTestId('app-nav-desktop').getByTestId('app-tab-bible').click();
  await page.getByRole('tab', { name: 'Сюжет', exact: true }).click();
  await expect(page.getByTestId('world-movement-tab')).toBeVisible();
  await expect(page.getByTestId('movement-scene-1-0')).toContainText('Вторая сцена.');
  await expect(page.getByTestId('movement-scene-2-0')).toContainText('Первая сцена.');
  await expect(page.getByTestId('movement-scene-2-1')).toContainText('Третья сцена.');
});

test('верхняя панель форматирования и расширенное контекстное меню', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Вместо рейла `#` — верхняя панель над текстом с начертанием, разметкой и вставками.
  const toolbar = page.getByTestId('format-toolbar');
  await expect(toolbar).toBeVisible();
  await expect(page.getByTestId('format-rail-toggle')).toHaveCount(0);
  await expect(page.getByTestId('editor-format-bold')).toBeVisible();
  await expect(page.getByTestId('editor-add-note')).toBeVisible();
  await expect(page.getByTestId('editor-insert-image')).toBeVisible();
  await expect(page.getByTestId('editor-epigraph')).toBeVisible();

  // Выделяем фразу в редакторе и открываем контекстное меню.
  const editor = page.getByTestId('chapter-rich-editor');
  await editor.evaluate((element: HTMLElement) => {
    const textNode = element.querySelector('div')?.firstChild as Text | null;
    if (!textNode) return;
    const range = document.createRange();
    range.setStart(textNode, 0);
    range.setEnd(textNode, Math.min(13, textNode.data.length));
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    element.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 320, clientY: 260 })
    );
  });

  const menu = page.getByTestId('editor-context-menu');
  await expect(menu).toBeVisible();
  await expect(menu).toContainText('Полужирный');
  await expect(menu).toContainText('Список');
  await expect(menu).toContainText('Системное сообщение');
  await expect(menu).toContainText('Разрыв сцены');
  await expect(menu).toContainText('Иллюстрация…');
  await expect(menu).toContainText('Эпиграф главы…');
  await expect(menu).toContainText('Добавить заметку');
  await expect(menu).toContainText('Выделить всё');
  await expect(menu).toContainText('Первая сцена');

  // «Выделить всё» из контекстного меню выделяет текст главы целиком.
  await menu.getByRole('menuitem', { name: /Выделить всё/ }).click();
  await expect(menu).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => window.getSelection()?.toString() ?? ''))
    .toContain('Вторая фраза.');

  // Заметка из контекстного меню открывает единую панель заметок.
  await editor.evaluate((element: HTMLElement) => {
    const textNode = element.querySelector('div')?.firstChild as Text | null;
    if (!textNode) return;
    const range = document.createRange();
    range.setStart(textNode, 0);
    range.setEnd(textNode, Math.min(13, textNode.data.length));
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    element.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 320, clientY: 260 })
    );
  });
  await page.getByTestId('editor-context-menu').getByRole('menuitem', { name: 'Добавить заметку' }).click();
  await expect(page.getByTestId('footnotes-panel')).toBeVisible();
  await expect(page.getByTestId('notes-count')).toHaveText('1');
});

test('режим отображения находится из меню, «О приложении» скрыт вне расширенного', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // В расширенном режиме служебные разделы видны, включая «О приложении».
  await page.getByTestId('app-tab-settings').click();
  await expect(page.getByTestId('settings-nav-about')).toBeVisible();
  await expect(page.getByTestId('settings-complexity')).toContainText('Режим отображения');

  // Переключаемся на стандартный: «О приложении» и «Для опытных» уходят.
  await page.getByTestId('interface-complexity-standard').click();
  await expect(page.getByTestId('settings-nav-about')).toHaveCount(0);
  await expect(page.getByTestId('settings-nav-advanced')).toHaveCount(0);
  await expect(page.getByTestId('settings-nav-service')).toBeVisible();

  // Поиск по настройкам находит режим отображения по житейским словам.
  await page.getByTestId('settings-search-input').fill('лёгкий');
  await expect(page.getByTestId('settings-search-result-complexity')).toBeVisible();
  await page.getByTestId('settings-search-input').fill('');

  // И из меню профиля есть прямой вход к переключателю.
  await page.getByTestId('header-profile-menu').click();
  await page.getByTestId('header-open-complexity').click();
  await expect(page.getByTestId('settings-complexity')).toBeVisible();
});

test('календарь: перелистывание месяцев и пометки дней сохраняются в книге', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('header-profile-menu').click();
  await page.getByTestId('header-calendar-goals').click();
  const dialog = page.getByRole('dialog', { name: 'Календарь и цели' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('calendar-day-panel')).toBeVisible();

  const label = dialog.getByTestId('calendar-month-label');
  const initialLabel = (await label.textContent()) ?? '';
  expect(initialLabel).toMatch(/\d{4}/);

  // Месяцы и годы листаются кнопками, без выпадающих списков.
  await dialog.getByTestId('calendar-next-month').click();
  await expect(label).not.toHaveText(initialLabel);
  await dialog.getByTestId('calendar-prev-month').click();
  await expect(label).toHaveText(initialLabel);

  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-10`;
  const cell = dialog.getByTestId(`calendar-day-${day}`);
  await cell.click();
  await expect(cell).toHaveAttribute('aria-pressed', 'true');

  await dialog.getByTestId('calendar-mark-vacation').click();
  await expect(cell).toHaveAttribute('data-mark', 'vacation');
  await expect(dialog.getByTestId('calendar-mark-vacation')).toHaveAttribute('aria-pressed', 'true');

  await dialog.getByTestId('calendar-mark-holiday').click();
  await expect(cell).toHaveAttribute('data-mark', 'holiday');

  // Отметка уехала в книгу: после закрытия и повторного открытия она на месте.
  await dialog.getByRole('button', { name: 'Готово' }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByTestId('header-profile-menu').click();
  await page.getByTestId('header-calendar-goals').click();
  const reopened = page.getByRole('dialog', { name: 'Календарь и цели' });
  await expect(reopened.getByTestId(`calendar-day-${day}`)).toHaveAttribute('data-mark', 'holiday');

  // Будущий месяц тоже можно планировать; «Снять отметку» возвращает обычный день.
  await reopened.getByTestId('calendar-next-month').click();
  const nextMonthLabel = (await reopened.getByTestId('calendar-month-label').textContent()) ?? '';
  const nextMonthDate = new Date(now.getFullYear(), now.getMonth() + 1, 10);
  const nextDay = `${nextMonthDate.getFullYear()}-${pad(nextMonthDate.getMonth() + 1)}-10`;
  expect(nextMonthLabel).toContain(String(nextMonthDate.getFullYear()));
  const futureCell = reopened.getByTestId(`calendar-day-${nextDay}`);
  await futureCell.click();
  await reopened.getByTestId('calendar-mark-weekend').click();
  await expect(futureCell).toHaveAttribute('data-mark', 'weekend');
  await reopened.getByTestId('calendar-mark-clear').click();
  await expect(futureCell).toHaveAttribute('data-mark', '');
});

test('на телефоне «Мир» переключает разделы подвкладками, а не выпадающим списком', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Открываем «Мир» через нижнее «Ещё» → «Мир».
  await page.getByTestId('mobile-tab-more').click();
  await page.getByTestId('mobile-more-section-bible').click();
  const nav = page.getByTestId('bible-nav-mobile');
  await expect(nav).toBeVisible();
  await expect(nav.getByRole('tab', { name: /Хронология/ })).toBeVisible();
  await nav.getByRole('tab', { name: /Хронология/ }).click();
  await expect(page.getByTestId('bible-panel-timeline')).toBeVisible();
  await expect(page.locator('select[data-testid="bible-nav-mobile"]')).toHaveCount(0);
});


test('в лёгком режиме в контекстном меню нет ИИ-меток и заметок для ИИ', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await page.getByTestId('app-tab-settings').click();
  await page.getByTestId('interface-complexity-light').click();
  await page.getByTestId('app-nav-desktop').getByTestId('app-tab-workspace').click();

  const editor = page.getByTestId('chapter-rich-editor');
  await expect(editor).toBeVisible();
  await editor.evaluate((element: HTMLElement) => {
    const textNode = element.querySelector('div')?.firstChild as Text | null;
    if (!textNode) return;
    const range = document.createRange();
    range.setStart(textNode, 0);
    range.setEnd(textNode, Math.min(9, textNode.data.length));
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    element.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 260 })
    );
  });

  const menu = page.getByTestId('editor-context-menu');
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Добавить заметку' })).toBeVisible();
  await expect(menu.getByTestId('editor-context-ai')).toHaveCount(0);
});


test('разделение главы по второму вхождению не режет по первому', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, {
    id: 'split-duplicate-book',
    title: 'Повтор фразы',
    genre: 'Проза',
    synopsis: 'Проверка разреза по выбранному вхождению.',
    chapters: [
      {
        id: 'split-duplicate-ch-1',
        number: 1,
        title: 'Начало',
        content: 'Утро. Да. Вечер. Да.',
      },
    ],
  });
  await gotoApp(page);

  const editor = page.getByTestId('chapter-rich-editor');
  await expect(editor).toBeVisible();
  await editor.evaluate((element: HTMLElement) => {
    const target = (element.textContent ?? '').lastIndexOf('Да.');
    if (target < 0) return;
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let position = 0;
    let startNode: Text | null = null;
    let endNode: Text | null = null;
    let startOffset = 0;
    let endOffset = 0;
    let node = walker.nextNode() as Text | null;
    while (node) {
      const next = position + node.data.length;
      if (!startNode && target < next) {
        startNode = node;
        startOffset = target - position;
      }
      if (!endNode && target + 3 <= next) {
        endNode = node;
        endOffset = target + 3 - position;
      }
      position = next;
      node = walker.nextNode() as Text | null;
    }
    if (!startNode || !endNode) return;
    const range = document.createRange();
    range.setStart(startNode, startOffset);
    range.setEnd(endNode, endOffset);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    element.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 320, clientY: 260 })
    );
  });

  const menu = page.getByTestId('editor-context-menu');
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Начать новую главу здесь' }).click();

  await expect
    .poll(async () => editor.evaluate((element: HTMLElement) => element.textContent ?? ''))
    .toContain('Вечер.');
  const firstChapterText = await editor.evaluate((element: HTMLElement) => element.textContent ?? '');
  expect(firstChapterText).toContain('Утро. Да. Вечер.');
  expect(firstChapterText).not.toContain('Вечер. Да.');
});


test('разделение главы в режиме разметки режет по выбранному диапазону', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedEditorPrefs(page, { mode: 'markup' });
  await seedBook(page, {
    id: 'split-duplicate-markup-book',
    title: 'Повтор фразы в разметке',
    genre: 'Проза',
    synopsis: 'Проверка разреза по диапазону в текстовом поле.',
    chapters: [
      {
        id: 'split-duplicate-markup-ch-1',
        number: 1,
        title: 'Начало',
        content: 'Утро. Да. Вечер. Да.',
      },
    ],
  });
  await gotoApp(page);

  const area = page.locator('[data-testid="chapter-text-frame"] textarea');
  await expect(area).toBeVisible();
  await area.evaluate((element: HTMLTextAreaElement) => {
    const at = element.value.lastIndexOf('Да.');
    element.focus();
    element.setSelectionRange(at, at + 3);
    element.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 320, clientY: 260 })
    );
  });

  const menu = page.getByTestId('editor-context-menu');
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Начать новую главу здесь' }).click();

  await expect.poll(() => area.inputValue()).toContain('Вечер.');
  const firstChapterText = await area.inputValue();
  expect(firstChapterText).toContain('Утро. Да. Вечер.');
  expect(firstChapterText).not.toContain('Вечер. Да.');
});


test('две главы: обе редактируются, различия подсвечены, прокрутка синхронна', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const longText = Array.from(
    { length: 36 },
    (_, index) => `Абзац ${index + 1}. Тихий вечер опускается над гаванью.`
  ).join('\n\n');
  await seedBook(page, {
    id: 'two-chapters-book',
    title: 'Две главы',
    genre: 'Проза',
    synopsis: 'Проверка одновременной работы с двумя главами.',
    chapters: [
      {
        id: 'two-chapters-1',
        number: 1,
        title: 'Первый вечер',
        content: `${longText}\n\nМАЯК светит ровно.`,
      },
      {
        id: 'two-chapters-2',
        number: 2,
        title: 'Второй вечер',
        content: `${longText}\n\nФОНАРЬ светит ровно.`,
      },
    ],
  });
  await gotoApp(page);

  await page.getByTestId('action-bar-menu').click();
  await page.getByTestId('action-bar-compare-chapters').click();
  await expect(page.getByTestId('two-chapters-view')).toBeVisible();
  const primaryPane = page.getByTestId('two-chapters-primary');
  const secondaryPane = page.getByTestId('two-chapters-secondary');
  await expect(primaryPane).toBeVisible();
  await expect(secondaryPane).toBeVisible();
  const diff = page.getByTestId('two-chapters-diff');
  await expect(diff).toBeVisible();
  await expect(diff).toContainText('ФОНАРЬ');

  // Обе колонки — настоящие редакторы: ввод в каждую меняет свою главу и diff.
  const primaryEditor = primaryPane.getByTestId('chapter-rich-editor');
  const secondaryEditor = secondaryPane.getByTestId('chapter-rich-editor');
  await primaryEditor.click();
  await page.keyboard.type(' ПРАВКА_ПЕРВОЙ');
  await secondaryEditor.click();
  await page.keyboard.type(' ПРАВКА_ВТОРОЙ');
  await expect.poll(async () => diff.textContent()).toContain('ПРАВКА_ПЕРВОЙ');
  await expect.poll(async () => diff.textContent()).toContain('ПРАВКА_ВТОРОЙ');

  // Синхронная прокрутка: движение в первой колонке двигает вторую.
  await primaryEditor.evaluate((element: HTMLElement) => {
    element.scrollTop = Math.min(240, element.scrollHeight - element.clientHeight);
  });
  await expect
    .poll(() => secondaryEditor.evaluate((element: HTMLElement) => element.scrollTop))
    .toBeGreaterThan(0);

  // Разделитель меняет ширину колонок и работает с клавиатуры.
  const divider = page.getByTestId('two-chapters-divider');
  await expect(divider).toBeVisible();
  const beforePrimary = (await primaryPane.boundingBox())!.width;
  const dividerBox = (await divider.boundingBox())!;
  await page.mouse.move(dividerBox.x + dividerBox.width / 2, dividerBox.y + 150);
  await page.mouse.down();
  await page.mouse.move(dividerBox.x + dividerBox.width / 2 + 120, dividerBox.y + 150, {
    steps: 4,
  });
  await page.mouse.up();
  await expect.poll(async () => (await primaryPane.boundingBox())!.width).toBeGreaterThan(
    beforePrimary + 70
  );
  await divider.focus();
  await divider.press('Home');
  await expect
    .poll(async () => (await primaryPane.boundingBox())!.width)
    .toBeLessThan(beforePrimary);

  // Пара глав сохраняется в сессии вкладки и переживает перезагрузку.
  await page.reload();
  await expect(page.getByTestId('two-chapters-view')).toBeVisible();
  await expect(page.getByTestId('two-chapters-primary-select')).toHaveValue('two-chapters-1');
  await expect(page.getByTestId('two-chapters-secondary-select')).toHaveValue('two-chapters-2');

  await page.getByTestId('two-chapters-swap').click();
  await expect(page.getByTestId('two-chapters-primary-select')).toHaveValue('two-chapters-2');
  await page.getByTestId('two-chapters-close').click();
  await expect(page.getByTestId('two-chapters-view')).toHaveCount(0);
});

test('две главы на узком экране складываются в вертикальный стек', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedBook(page, {
    id: 'two-chapters-narrow-book',
    title: 'Узкие две главы',
    genre: 'Проза',
    synopsis: 'Проверка адаптивности сравнения глав.',
    chapters: [
      { id: 'narrow-1', number: 1, title: 'Первая', content: 'Первый текст.' },
      { id: 'narrow-2', number: 2, title: 'Вторая', content: 'Второй текст.' },
    ],
  });
  await gotoApp(page);
  await page.getByTestId('action-bar-menu').click();
  await page.getByTestId('action-bar-compare-chapters').click();
  await expect(page.getByTestId('two-chapters-view')).toBeVisible();
  await expect(page.getByTestId('two-chapters-divider')).toHaveCount(0);
  const primaryBox = (await page.getByTestId('two-chapters-primary').boundingBox())!;
  const secondaryBox = (await page.getByTestId('two-chapters-secondary').boundingBox())!;
  // Колонки стоят одна под другой, без горизонтального переполнения.
  expect(secondaryBox.y).toBeGreaterThanOrEqual(primaryBox.y + primaryBox.height - 2);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  );
  expect(overflow).toBeLessThanOrEqual(1);

  // Вторая глава удалена — режим сам подставляет оставшуюся или закрывается.
  await page.getByTestId('two-chapters-close').click();
  await expect(page.getByTestId('two-chapters-view')).toHaveCount(0);
});
