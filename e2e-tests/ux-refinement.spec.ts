import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import {
  gotoApp,
  registerStorageCleanup,
  seedBook,
  seedBooks,
  waitForIndexedDbValue,
  type BookFixture,
} from './fixtures/book';
import { STORAGE_KEYS } from '../src/utils/storageKeys';

/**
 * Повторный UX-проход по живому интерфейсу: меню профиля без технических
 * деталей, верхние фильтры библиотеки по авторским формам, календарь и цели,
 * настройка шрифта рукописи и спокойное состояние Библии без выбранной книги.
 */

const BOOK: BookFixture = {
  id: 'ux-refinement-book',
  title: 'Тихий порт',
  genre: 'Проза',
  synopsis: 'Книга для проверки повторных UX-правок.',
  chapters: [
    {
      id: 'ux-refinement-ch-1',
      number: 1,
      title: 'Глава 1',
      plan: '',
      content: 'Тихий вечер опускался на порт.',
    },
  ],
};

function localDay(offset = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

async function openProfileMenu(page: Page): Promise<void> {
  await page.getByTestId('header-profile-menu').click();
}

test('меню профиля — про книгу: календарь и цели, ссылка на оформление, без API и метрик', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, {
    ...BOOK,
    dailyHistory: { [localDay(-1)]: 2000, [localDay(-2)]: 4000 },
  });
  await gotoApp(page);

  await openProfileMenu(page);

  // Технические блоки ушли из меню профиля в «Настройки → Подключение».
  await expect(page.getByTestId('header-metrics')).toHaveCount(0);
  await expect(page.getByTestId('profile-key-status')).toHaveCount(0);
  await expect(page.getByTestId('header-layout')).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: /Ключи и модели API/ })).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: /Расход ИИ/ })).toHaveCount(0);

  // Книга и сегодняшний результат в основном счётчике.
  await expect(page.getByTestId('header-today-progress')).toContainText('Сегодня:');
  await expect(page.getByTestId('header-today-progress')).toContainText('а.л.');

  // Сетка тем остаётся в меню профиля: 2×3, все подписи видны целиком.
  const themeGroup = page.getByTestId('header-theme-segments');
  await expect(themeGroup).toBeVisible();
  await expect(themeGroup.getByRole('button')).toHaveCount(6);
  for (const label of ['Светлая', 'Бумага', 'Контраст', 'Тёмная', 'Графит', 'Глубина']) {
    const button = themeGroup.getByRole('button', { name: label });
    await expect(button).toBeVisible();
    expect(await button.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
  const rows = await themeGroup
    .getByRole('button')
    .evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect().top));
  expect(new Set(rows).size).toBe(3);
  await expect(page.getByTestId('header-open-appearance')).toBeVisible();

  // «Календарь и цели…» открывает одно окно с прогрессом, календарём и целями.
  await page.getByTestId('header-calendar-goals').click();
  const dialog = page.getByRole('dialog', { name: 'Календарь и цели' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('goals-today')).toContainText('а.л.');
  await expect(dialog.getByTestId('goals-streak')).toContainText('2');
  await expect(dialog.getByTestId(`calendar-day-${localDay(-1)}`)).toHaveAttribute('data-delta', '2000');

  await dialog.getByTestId('goals-writing-input').fill('1');
  await dialog.getByTestId('save-writing-goal').click();
  await expect(dialog.getByTestId('clear-writing-goal')).toBeVisible();
  await expect(dialog.getByTestId('goals-writing-input')).toHaveValue('1');

  await dialog.getByTestId('goals-publication-input').fill('0,5');
  await dialog.getByTestId('save-publication-goal').click();
  await expect(dialog.getByTestId('clear-publication-goal')).toBeVisible();

  await dialog.getByRole('button', { name: 'Готово' }).click();
  await expect(dialog).toHaveCount(0);
});

test('библиотека фильтрует по авторским формам: романы, повести, рассказы, циклы, сборники, другое', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const volume = (id: string, title: string, form: BookFixture['form'], extra: Partial<BookFixture> = {}): BookFixture => ({
    id,
    title,
    genre: 'Проза',
    synopsis: 'Описание без названия формы.',
    form,
    chapters: [{ id: `${id}-ch`, number: 1, title: 'Глава 1', plan: '', content: 'Один абзац.' }],
    ...extra,
  });
  await seedBooks(page, [
    volume('ux-novel', 'Большая книга', 'novel', { seriesId: 'cycle-1' }),
    volume('ux-novella', 'Средняя книга', 'novella'),
    volume('ux-story', 'Короткая книга', 'story'),
    volume('ux-collection', 'Книга рассказов', 'collection'),
    volume('ux-other', 'Необычная книга', 'other'),
  ]);
  await gotoApp(page);
  await page.getByTestId('app-tab-projects').click();
  await expect(page.getByRole('heading', { name: 'Мои книги и рассказы' })).toBeVisible();

  await expect(page.getByTestId('projects-filter-novels')).toContainText('Романы');
  await expect(page.getByTestId('projects-filter-novellas')).toContainText('Повести');
  await expect(page.getByTestId('projects-filter-stories')).toContainText('Рассказы');
  await expect(page.getByTestId('projects-filter-cycles')).toContainText('Циклы');
  await expect(page.getByTestId('projects-filter-collections')).toContainText('Сборники');
  await expect(page.getByTestId('projects-filter-other')).toContainText('Другое');

  await expect(page.getByTestId('projects-count-novels')).toHaveText('1');
  await expect(page.getByTestId('projects-count-novellas')).toHaveText('1');
  await expect(page.getByTestId('projects-count-stories')).toHaveText('1');
  await expect(page.getByTestId('projects-count-cycles')).toHaveText('1');
  await expect(page.getByTestId('projects-count-collections')).toHaveText('1');
  await expect(page.getByTestId('projects-count-other')).toHaveText('1');

  await page.getByTestId('projects-filter-novellas').click();
  await expect(page.getByTestId('project-card-ux-novella')).toBeVisible();
  await expect(page.getByTestId('project-card-ux-novel')).toHaveCount(0);

  await page.getByTestId('projects-filter-stories').click();
  await expect(page.getByTestId('project-card-ux-story')).toBeVisible();
  await expect(page.getByTestId('project-card-ux-novella')).toHaveCount(0);

  await page.getByTestId('projects-filter-cycles').click();
  await expect(page.getByTestId('project-card-ux-novel')).toBeVisible();
  await expect(page.getByTestId('project-card-ux-story')).toHaveCount(0);

  await page.getByTestId('projects-filter-other').click();
  await expect(page.getByTestId('project-card-ux-other')).toBeVisible();

  await page.getByTestId('projects-filter-collections').click();
  await expect(page.getByTestId('project-card-ux-collection')).toBeVisible();

  await page.getByTestId('projects-filter-novels').click();
  await expect(page.getByTestId('projects-filter-novels')).toHaveAttribute('aria-pressed', 'true');
  // Форма больше не дублируется отдельным маленьким бейджем внутри карточки.
  await expect(page.getByTestId('project-card-ux-novel')).not.toContainText('роман');
});

test('шрифт рукописи настраивается в «Настройках → Интерфейс» и применяется к тексту главы', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  registerStorageCleanup({
    localKeys: [STORAGE_KEYS.editorPrefs],
    dbKeys: [STORAGE_KEYS.editorPrefs],
  });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('app-tab-settings').click();
  await page.getByTestId('settings-interface-tab-reading').click();
  await expect(page.getByTestId('editor-settings')).toBeVisible({ timeout: 20_000 });

  await page.getByTestId('editor-font-family').click();
  await page.getByRole('option', { name: 'Georgia' }).click();
  await page.getByTestId('editor-font-size').click();
  await page.getByRole('option', { name: '20 px' }).click();
  await page.getByTestId('editor-line-height').click();
  await page.getByRole('option', { name: '2' }).click();
  await expect(page.getByTestId('editor-font-preview')).toBeVisible();

  await page.getByRole('navigation').getByRole('button', { name: 'Текст', exact: true }).click();
  const editor = page.getByTestId('chapter-rich-editor');
  await expect(editor).toBeVisible();

  const typography = await editor.evaluate(el => {
    const style = getComputedStyle(el);
    return {
      fontFamily: style.fontFamily,
      fontSize: style.fontSize,
      lineHeight: style.lineHeight,
    };
  });
  expect(typography.fontFamily).toContain('Georgia');
  expect(typography.fontSize).toBe('20px');
  expect(typography.lineHeight).toBe('40px');

  // Настройка устройства пишется в хранилище с дебаунсом: дожидаемся записи,
  // иначе перезагрузка честно покажет ещё старое значение.
  await waitForIndexedDbValue(page, STORAGE_KEYS.editorPrefs, 'georgia');

  await page.reload();
  await expect(page.getByTestId('boot-splash')).toHaveCount(0, { timeout: 30_000 });
  const persisted = await page.getByTestId('chapter-rich-editor').evaluate(el => {
    const style = getComputedStyle(el);
    return { fontFamily: style.fontFamily, fontSize: style.fontSize, lineHeight: style.lineHeight };
  });
  expect(persisted).toEqual(typography);
});

test('Библия без выбранной книги показывает пустое состояние с действиями, а не ошибку', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('app-tab-projects').click();
  await expect(page.getByTestId(`project-card-${BOOK.id}`)).toBeVisible({ timeout: 20_000 });
  await page.getByTestId(`project-more-${BOOK.id}`).click();
  await page.getByTestId(`project-delete-${BOOK.id}`).click();
  await page.getByTestId('confirm-dialog-accept').click();
  await expect(page.getByTestId(`project-card-${BOOK.id}`)).toHaveCount(0);

  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Мир', exact: true })
    .click();
  await expect(page.getByTestId('bible-empty-no-book')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('app-error-boundary')).toHaveCount(0);
  await expect(page.getByTestId('bible-empty-no-book')).toContainText('Книга не выбрана');
  await expect(page.getByTestId('bible-open-library')).toBeVisible();

  await page.getByTestId('bible-open-library').click();
  await expect(page.getByRole('heading', { name: 'Мои книги и рассказы' })).toBeVisible();
});

test('выпадающий выбор книги в шапке переключает открытую книгу', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBooks(page, [
    {
      ...BOOK,
      id: 'ux-switcher-one',
      title: 'Первая книга',
      chapters: [{ id: 'sw-1', number: 1, title: 'Глава 1', content: 'Первый текст.' }],
    },
    {
      ...BOOK,
      id: 'ux-switcher-two',
      title: 'Вторая книга',
      chapters: [{ id: 'sw-2', number: 1, title: 'Глава 1', content: 'Второй текст.' }],
    },
  ]);
  await gotoApp(page);

  await page.getByTestId('header-book-switcher').click();
  await page.getByTestId('book-switcher-item-ux-switcher-two').click();
  await expect(page.getByTestId('header-book-title')).toHaveText('Вторая книга');
  await expect(page.getByTestId('chapter-rich-editor')).toContainText('Второй текст.');
});

test('у книги в цикле в «Мире» есть вход в общий мир цикла', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, { ...BOOK, id: 'ux-cycle-book', seriesId: 'cycle-1' });
  await gotoApp(page);

  await page.getByTestId('app-nav-desktop').getByTestId('app-tab-bible').click();
  await page.getByTestId('bible-scope').getByRole('button', { name: 'Цикл' }).click();
  const overview = page.getByTestId('bible-cycle-overview');
  await expect(overview).toBeVisible();
  await expect(overview).toContainText('Общий мир цикла');
  await page.getByTestId('bible-open-series').click();
  await expect(page.getByTestId('series-overview-dialog')).toBeVisible();
  await expect(page.getByTestId('series-tab-canon')).toBeVisible();
});

test('вкладка «Сюжет → Сцены» показывает путь элементов мира по главам и сценам', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, {
    ...BOOK,
    id: 'ux-movement-book',
    entities: {
      characters: [
        { id: 'mv-c1', name: 'Виктор', description: 'Герой', status: 'active', location: 'Порт' },
      ],
      locations: [
        { id: 'mv-l1', name: 'Порт', description: 'Гавань', status: 'active' },
      ],
      items: [],
      plotLines: [],
    },
    chapters: [
      {
        id: 'mv-ch-1',
        number: 1,
        title: 'Прибытие',
        scenePlan: { place: 'Порт', pov: 'Виктор' },
        content: 'Виктор сошёл на берег в Порту.\n\n* * *\n\nНа маяке никого не было.',
      },
    ],
  });
  await gotoApp(page);

  await page.getByTestId('app-nav-desktop').getByTestId('app-tab-bible').click();
  await page.getByRole('tab', { name: 'Сюжет', exact: true }).click();
  const section = page.getByTestId('story-movement-tab');
  await expect(section).toBeVisible();
  await expect(page.getByTestId('story-view-scenes')).toHaveAttribute('aria-selected', 'true');
  const tab = page.getByTestId('world-movement-tab');
  await expect(tab).toBeVisible();
  await expect(page.getByTestId('movement-chapter-1')).toContainText('Прибытие');
  await expect(page.getByTestId('movement-scene-1-0')).toContainText('Место: Порт');
  await expect(page.getByTestId('movement-scene-1-0')).toContainText('Виктор');
  await expect(page.getByTestId('movement-characters')).toContainText('Порт');
});
