import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, registerStorageCleanup, seedBook, type BookFixture } from './fixtures/book';
import { STORAGE_KEYS } from '../src/utils/storageKeys';
import { openContextSection } from './fixtures/contextPanel';

/**
 * Правая область рабочей зоны: **полоса значков** и один открытый раздел.
 *
 * «Слайд-бара» с вкладками «Глава»/«Библия» и стопкой сворачиваемых секций
 * больше нет. Порядок значков задан реестром `data/contextSections.ts`:
 * Замысел → Замечания и правки → План и ориентиры → Идеи для продолжения →
 * Арки и финал.
 *
 * POV отдельного значка не носит: точка зрения — ограничение того же текста, что
 * описывает план, поэтому она строкой живёт внутри «Плана» и только в экспертном
 * режиме. Иллюстрации уехали в меню «…» строки рабочей зоны (`chapter-images`).
 *
 * Счётчик на значке — прирост содержимого с прошлого просмотра. Базовый замер
 * (счётчик не появляется у непросмотренного раздела) и съём счётчика при
 * открытии — два обещания этой механики, они и проверяются.
 */

const BOOK: BookFixture = {
  id: 'context-sections-book',
  title: 'Секции панели',
  genre: 'Проза',
  synopsis: 'Книга для проверки полосы значков правой области.',
  chapters: [
    {
      id: 'sections-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена: маяк включается сам.',
      content: 'Тихий вечер. Маяк включился сам.',
      summary: 'Маяк погас, смотритель пропал.',
      continuationSuggestions: ['Осмотреть подвал маяка.', 'Найти дневник смотрителя.'],
    },
  ],
};

/**
 * Книга, у которой замысел уже отработал: структура создана (`briefSeedAppliedAt`)
 * и распознаны все семь компонентов. Значок «Замысел» такую книгу не носит —
 * но вход к замыслу остаётся в меню книги.
 */
const APPLIED_BRIEF_BOOK: BookFixture = {
  ...BOOK,
  id: 'context-brief-applied-book',
  title: 'Замысел применён',
  briefSeedAppliedAt: 1,
  creativeBrief: {
    conflict: 'Смотритель боится собственного света.',
    arc: 'От страха к принятию.',
    finale: 'Маяк гаснет навсегда.',
    turningPoints: ['Ночь без света'],
    hooks: ['Первый сигнал'],
    characters: ['Смотритель'],
    locations: ['Маяк'],
    raw: '## КОНФЛИКТ\nСмотритель боится света.',
  },
  chapters: [
    {
      id: 'sections-applied-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена.',
      content: 'Тихий вечер.',
    },
  ],
};

const DESKTOP = { width: 1440, height: 900 };

/** Экспертный режим: включает строку POV в «Плане» (и раздел «Детали»). */
async function enableExpertMode(page: Page): Promise<void> {
  await page.getByTestId('header-profile-menu').click();
  await page
    .getByTestId('header-ui-mode')
    .getByRole('switch', { name: 'Экспертный режим' })
    .click();
  await page.keyboard.press('Escape');
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'expert');
}

/**
 * Подписи значков правой области в порядке отрисовки.
 *
 * Ждём появления полосы: слот правой панели считается по media query, поэтому
 * первый кадр после загрузки может быть без неё.
 *
 * `aria-label` значка объявляет **намерение** — «Открыть раздел: План и
 * ориентиры» у неактивного и «Свернуть раздел: …» у активного: одно действие,
 * два имени (`docs/DESIGN_SYSTEM.md`, полоса значков). Этот спек проверяет
 * порядок и состав **тем**, поэтому действие срезается, а имя раздела остаётся.
 */
async function railLabels(page: Page): Promise<Array<string | null>> {
  const sections = page.getByTestId('context-rail-sections');
  await sections.waitFor();
  return sections.locator('button').evaluateAll(nodes =>
    nodes.map(node => {
      const label = node.getAttribute('aria-label');
      return label ? label.replace(/^(?:Открыть|Свернуть) раздел: /, '') : label;
    })
  );
}

test('на первой главе значки идут в порядке работы над главой', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await seedBook(page, BOOK);
  await gotoApp(page);
  await enableExpertMode(page);

  expect(await railLabels(page)).toEqual([
    'Замысел',
    'Замечания и правки',
    'План и ориентиры',
    'Идеи для продолжения',
    'Арки и финал',
  ]);

  // POV и иллюстрации — не разделы полосы: POV строкой живёт в «Плане», вход к
  // иллюстрациям — меню «…» строки рабочей зоны.
  for (const name of ['POV', 'Иллюстрации', 'Граф сюжета', 'Библия']) {
    await expect(
      page.getByTestId('context-rail').getByRole('button', { name })
    ).toHaveCount(0);
  }
});

test('в простом режиме нет строки POV, а разделы те же', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await seedBook(page, BOOK);
  await gotoApp(page);

  await expect(page.locator('html')).toHaveAttribute('data-mode', 'simple');
  expect(await railLabels(page)).toEqual([
    'Замысел',
    'Замечания и правки',
    'План и ориентиры',
    'Идеи для продолжения',
    'Арки и финал',
  ]);

  // Писатель держит фокал по умолчанию: строки выбора точки зрения нет.
  await openContextSection(page, /План и ориентиры/);
  await expect(page.getByTestId('chapter-plan-section')).toBeVisible();
  await expect(page.getByTestId('chapter-pov')).toHaveCount(0);
});

test('в экспертном режиме точка зрения — первой строкой «Плана»', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await seedBook(page, BOOK);
  await gotoApp(page);
  await enableExpertMode(page);

  await openContextSection(page, /План и ориентиры/);
  const pov = page.getByTestId('chapter-pov');
  await expect(pov).toBeVisible();

  // Строка стоит **над** планом: она ограничивает тот же текст.
  const povBox = await pov.boundingBox();
  const planBox = await page.getByTestId('chapter-plan-section').boundingBox();
  expect(povBox).not.toBeNull();
  expect(planBox).not.toBeNull();
  expect(povBox!.y).toBeLessThan(planBox!.y);
});

test('значок открывает один раздел, повторное нажатие закрывает его', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Раздела нет, пока его не открыли: справа стоит только полоса значков —
  // постоянная, как рейл дерева глав.
  await expect(page.getByTestId('context-section-column')).toHaveCount(0);
  await expect(page.getByTestId('context-rail')).toBeVisible();

  await page.getByTestId('context-rail-plan').click();
  const column = page.getByTestId('context-section-column');
  await expect(column).toBeVisible();
  await expect(column).toContainText('План и ориентиры');
  await expect(page.getByTestId('chapter-plan-section')).toBeVisible();

  // Имя раздела печатается **один** раз и одним компонентом в колонке и в листе.
  await expect(column.getByTestId('context-section-heading')).toHaveCount(1);
  await expect(column.getByTestId('context-section-heading')).toContainText('План и ориентиры');

  // Соседний раздел заменяет содержимое, а не добавляется к нему: панель
  // показывает ровно одну тему.
  await page.getByTestId('context-rail-ideas').click();
  await expect(column).toContainText('Идеи для продолжения');
  await expect(page.getByTestId('chapter-plan-section')).toHaveCount(0);

  // Повторное нажатие закрывает раздел — значок и есть ответ «что открыто».
  await page.getByTestId('context-rail-ideas').click();
  await expect(page.getByTestId('context-section-column')).toHaveCount(0);
});

test('счётчик изменений появляется у закрытого раздела и снимается при открытии', async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await seedBook(page, BOOK);

  // Прошлый просмотр «идей» запомнил пустую подборку: в главе две идеи, значит
  // прирост — 2. Записи остальных разделов нет: это базовый замер, счётчика нет.
  registerStorageCleanup({ localKeys: [STORAGE_KEYS.contextSeen] });
  await page.addInitScript(
    ([key, value]) => window.localStorage.setItem(key as string, value as string),
    [STORAGE_KEYS.contextSeen, JSON.stringify({ 'context-sections-book|sections-ch-1|ideas': { count: 0, fingerprint: '' } })] as [
      string,
      string,
    ]
  );

  await gotoApp(page);

  await expect(page.getByTestId('context-rail-badge-ideas')).toHaveText('2');
  // У разделов без записи счётчика нет: первый показ — базовый замер.
  await expect(page.getByTestId('context-rail-badge-plan')).toHaveCount(0);

  // Открыли раздел — он просмотрен, счётчик снят.
  await openContextSection(page, /Идеи для продолжения/);
  await expect(page.getByTestId('context-rail-badge-ideas')).toHaveCount(0);
});

/**
 * Замысел — книга, а не глава, и нужен он ровно до тех пор, пока структура из
 * брифа не создана. После применения значок уходит из полосы, а вход остаётся
 * в меню книги — иначе карточку было бы не найти.
 */
test('применённый замысел уходит из полосы и остаётся в меню книги', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await seedBook(page, APPLIED_BRIEF_BOOK);
  await gotoApp(page);

  expect(await railLabels(page)).toEqual([
    'Замечания и правки',
    'План и ориентиры',
    'Идеи для продолжения',
    'Арки и финал',
  ]);

  // Вход к замыслу — у книги: пункт меню карточки открывает ту же карточку брифа.
  await page.getByRole('navigation').getByRole('button', { name: 'Книги', exact: true }).click();
  await page.getByTestId(`project-more-${APPLIED_BRIEF_BOOK.id}`).click();
  await page.getByTestId(`project-brief-${APPLIED_BRIEF_BOOK.id}`).click();
  await expect(page.getByTestId('book-brief-dialog')).toBeVisible();
});

/**
 * Провенанс замечаний в разделе «Замечания и правки»: три группы вместо одного
 * списка. Замечание никогда не исчезает — оно меняет группу, а кнопка
 * «Переписать по замечаниям» считает только актуальные.
 */
const FEEDBACK_BOOK: BookFixture = {
  ...BOOK,
  id: 'context-feedback-book',
  title: 'Провенанс замечаний',
  chapters: [
    {
      id: 'context-feedback-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена.',
      content: 'Тьма сгущалась над лесом, и фонарь погас.',
      styleFeedback: {
        marks: [
          {
            id: 'mark-actual',
            verdict: 'bad',
            quote: 'Тьма сгущалась над лесом',
            note: 'Штамп финала',
            createdAt: 1,
          },
          {
            id: 'mark-applied',
            verdict: 'bad',
            quote: 'Фонарь погас',
            note: 'Штамп в финале абзаца',
            createdAt: 2,
            appliedAt: 3,
          },
        ],
        notes: [
          {
            id: 'note-orphaned',
            text: 'Больше действия в диалогах',
            createdAt: 4,
            orphanedAt: 5,
          },
        ],
      },
    },
  ],
};

/**
 * Замечания импорта — те же заметки главы (`origin: 'import'`), но отдельной
 * группой: автор видит, что это разбор сторонней рукописи, а не его пометки.
 * Второго значка в полосе у группы нет — действие «Переписать по замечаниям»
 * одно на секцию.
 */
const IMPORTED_NOTES_BOOK: BookFixture = {
  id: 'context-import-notes-book',
  title: 'Книга из рукописи',
  genre: 'Проза',
  synopsis: 'Книга, у которой есть замечания аналитика импорта.',
  chapters: [
    {
      id: 'import-notes-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена.',
      content: 'Он ждал этого дня дольше, чем готов был признать.',
      styleFeedback: {
        marks: [],
        notes: [
          {
            id: 'note-import',
            text: 'нестыковка: Хозяин ждёт этого дня дольше, чем знаком с Марией. · правка: Уточнить, когда они познакомились.',
            createdAt: 1,
            origin: 'import',
            quote: 'ждал этого дня дольше',
          },
          { id: 'note-author', text: 'Больше действия в диалогах', createdAt: 2 },
        ],
      },
    },
  ],
};

test('замечания импорта — отдельная группа, счётчик и удаление общие', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await seedBook(page, IMPORTED_NOTES_BOOK);
  await gotoApp(page);

  await openContextSection(page, /Замечания и правки/);
  const group = page.getByTestId('context-style-import-issues');
  await expect(group).toBeVisible();
  await expect(group).toContainText('Замечания импорта: 1');
  await expect(group).toContainText('из разбора рукописи');

  // Карточка: тип замечания в тексте, цитата-якорь и предлагаемая правка.
  const card = page.getByTestId('context-style-import-note');
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('нестыковка');
  await expect(card).toContainText('ждал этого дня дольше');
  await expect(card).toContainText('Уточнить, когда они познакомились');

  // Авторская заметка осталась в своей группе, а кнопка ревизии считает обе.
  await expect(page.getByTestId('context-style-actual')).toContainText(
    'Больше действия в диалогах'
  );
  await expect(page.getByRole('button', { name: /Переписать по замечаниям/ })).toContainText(
    '(2)'
  );

  // Удаление — то же действие, что у заметки автора: пункт не исчезает молча, а
  // убирается автором, и группа вместе с ним.
  await card.getByRole('button', { name: 'Удалить отметку' }).click();
  await expect(page.getByTestId('context-style-import-issues')).toHaveCount(0);
  await expect(page.getByTestId('context-style-actual')).toContainText(
    'Больше действия в диалогах'
  );
});

test('замечания разложены по группам, а счётчик кнопки считает только актуальные', async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await seedBook(page, FEEDBACK_BOOK);
  await gotoApp(page);

  await openContextSection(page, /Замечания и правки/);
  const actual = page.getByTestId('context-style-actual');
  await expect(actual).toContainText('К этому тексту: 1');
  await expect(actual).toContainText('Штамп финала');

  // Применённое и устаревшее свёрнуты: они не мешают работе над главой.
  const applied = page.getByTestId('context-style-applied');
  const orphaned = page.getByTestId('context-style-orphaned');
  await expect(applied).toContainText('Применено: 1');
  await expect(orphaned).toContainText('Устарело: 1');
  await expect(applied).not.toContainText('Штамп в финале абзаца');

  // Раскрытие показывает сам пункт — замечания не исчезают молча.
  await page.getByTestId('context-style-applied-toggle').click();
  await expect(applied).toContainText('Штамп в финале абзаца');

  // Кнопка ревизии считает только пункты к этому тексту: устаревшая заметка и
  // применённая метка в новый прогон не едут.
  await expect(page.getByRole('button', { name: /Переписать по замечаниям/ })).toContainText(
    '(1)'
  );
});

/**
 * Лист на телефоне: полоса значков горизонтальная, но геометрия та же — 48px из
 * токена `RAIL_ROW` (а не «36 + отступы»), и имя раздела печатается один раз:
 * шапка листа называет панель («Контекст главы»), раздел — заголовок раздела.
 */
test('в листе на 390×844 полоса значков 48px и одно имя раздела', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('mobile-tab-world').click();
  const sheet = page.getByRole('dialog', { name: 'Контекст главы' });
  await expect(sheet.getByTestId('context-rail')).toBeVisible();

  const row = await sheet.getByTestId('context-rail').boundingBox();
  expect(row, 'полоса значков должна быть видна').not.toBeNull();
  expect(Math.round(row!.height)).toBe(48);

  await sheet.getByTestId('context-rail-plan').click();
  await expect(sheet.getByTestId('context-section-heading')).toHaveCount(1);
  await expect(sheet.getByTestId('context-section-heading')).toContainText('План и ориентиры');
});
