import { test, expect } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp } from './fixtures/book';
import { enableExpertMode } from './fixtures/ui-mode';

/**
 * Мастер импорта Библиотеки (Детали → Библиотека → «Импорт через ИИ»).
 *
 * Проверяем исходы, а не внутреннюю геометрию: ключа API в тестах нет, поэтому
 * канал по умолчанию — внешний чат, промпт копируется, ответ модели вставляется
 * вручную, разбор показывает кандидата, а применение пишет в оверлей через стор.
 * Отдельный тест ведёт манеру: пачка пресетов становится своими записями
 * под-вкладки «Манеры». Ещё один фиксирует deep-link из мастера в
 * «Промпт-мастерскую» на нужную под-вкладку.
 *
 * Чего здесь нет намеренно: дифф «было → станет» и счётчик целей живут в панели
 * предпросмотра и открываются наведением строки — это внутренняя механика
 * каталога, и её держат unit-тесты разбора; e2e проверяет то, что видит автор:
 * кандидат разобран, применение отчиталось, запись появилась в списке.
 */

/** Жанр, которого нет в справочнике: импорт обязан создать его своим. */
const IMPORTED_GENRE = 'Тестовый жанр импорта';
/** Встроенный жанр: используется для проверки обогащения. */
const CATALOG_GENRE = 'Детектив';
/** Манеры с таким именем в Библиотеке нет: импорт обязан создать свою. */
const IMPORTED_MANNER = 'Манерный нуар';

const GENRE_RESPONSE = JSON.stringify([
  {
    name: IMPORTED_GENRE,
    description: 'Жанр про проверку импорта.',
    landmarks: ['Эталон импорта'],
    family: 'Прочее',
  },
]);

/** Ответ пачки манер: один пресет без автора — имя, жанр и операторы. */
const MANNER_RESPONSE = JSON.stringify([
  {
    name: IMPORTED_MANNER,
    genre: 'Детектив',
    style: {
      syntax: 'Короткие рубленые фразы без вводных',
      lexicon: 'Городская лексика, минимум эпитетов',
      metaphor: 'Скупые сравнения на один образ',
      tempo: 'быстрый',
      pov: 'Первое лицо, настоящее время',
      tonality: 'Холодная отстранённость',
      antiPatterns: ['пафос'],
    },
  },
]);

/** Ответ обогащения встроенного жанра: то же имя, новое описание. */
const ENRICH_RESPONSE = JSON.stringify([
  {
    name: CATALOG_GENRE,
    description: 'Расследование с ясной логикой и уликами.',
    landmarks: ['Эталон детектива'],
  },
]);

async function openLibrary(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enableExpertMode(page);
  await gotoApp(page);
  await page.getByRole('navigation').getByRole('button', { name: 'Детали', exact: true }).click();
  await page.getByRole('tab', { name: 'Библиотека' }).click();
  await expect(page.getByRole('tab', { name: 'Библиотека' })).toHaveAttribute(
    'aria-selected',
    'true'
  );
}

async function openLibraryGenres(page: Page): Promise<void> {
  await openLibrary(page);
  await page.getByRole('button', { name: /^Жанры/ }).click();
  // Список жанров собирается локально (каноны + оверлей), но грузится вместе с
  // панелью: ждём реальные строки, а не скелетон.
  await expect(page.getByTestId('library-genres-list')).toBeVisible({ timeout: 30_000 });
}

async function openLibraryPresets(page: Page): Promise<void> {
  await openLibrary(page);
  await page.getByRole('button', { name: /^Манеры/ }).click();
  await expect(page.getByTestId('library-presets-list')).toBeVisible({ timeout: 30_000 });
}

/** Шаг 1 → 4: тип и канал уже выбраны, поэтому просто идём вперёд. */
async function goToPromptStep(page: Page): Promise<void> {
  for (let i = 0; i < 3; i += 1) {
    await page.getByRole('button', { name: 'Далее' }).click();
  }
  await expect(page.getByTestId('library-import-response')).toBeVisible();
}

/**
 * Действие записи живёт **в панели описания**, а не в строке: сначала фокус
 * строки (клик открывает панель), затем кнопка внутри `*-detail`.
 */
async function clickDetailAction(
  page: Page,
  rowTestId: string,
  detailTestId: string,
  actionTestId: string
): Promise<void> {
  await page.getByTestId(rowTestId).click();
  const detail = page.getByTestId(detailTestId);
  await expect(detail).toBeVisible();
  await detail.getByTestId(actionTestId).click();
}

test('мастер импорта открывается из шапки и подписывает шаги словами', async ({ page }) => {
  await openLibraryGenres(page);

  // Единственный вход «с нуля» — кнопка в шапке Библиотеки; она открывает мастер
  // с типом активной под-вкладки («Жанры»).
  await page.getByTestId('library-import-open').click();
  await expect(page.getByRole('heading', { name: 'Импорт через ИИ' })).toBeVisible();
  await expect(page.getByTestId('library-import-context')).toContainText('Импорт жанров');

  // Полоса шагов — только слова: цифр-«иконок» в доступных именах нет.
  const steps = page.getByRole('group', { name: 'Шаги импорта' });
  for (const label of ['Что добавить', 'Как', 'Параметры', 'Промпт и ответ']) {
    await expect(steps.getByRole('button', { name: label, exact: true })).toBeVisible();
  }

  // Второго входа в то же действие нет: в под-вкладках кнопки импорта не живут.
  await page.getByRole('button', { name: 'Отмена' }).click();
  await expect(page.getByRole('heading', { name: 'Импорт через ИИ' })).toHaveCount(0);
  await expect(page.getByTestId('library-genres-import')).toHaveCount(0);
  await expect(page.getByTestId('library-import-open')).toBeVisible();
});

test('импорт жанра из ответа внешнего чата создаёт свою запись', async ({ page }) => {
  await openLibraryGenres(page);

  await page.getByTestId('library-import-open').click();
  await goToPromptStep(page);

  // Внешний контур: промпт свёрнут (это транспорт), текст читается после раскрытия.
  await page
    .getByTestId('library-import-prompt-block')
    .getByRole('button', { name: /Промпт/ })
    .first()
    .click();
  await expect(page.getByTestId('library-import-prompt')).toContainText(
    'составитель справочника жанров'
  );

  await page.getByTestId('library-import-response').fill(GENRE_RESPONSE);

  // Разбор показывает одного кандидата, он же принят по умолчанию.
  await expect(page.getByTestId('import-preview-summary')).toContainText('Принято 1 из 1');
  await expect(page.getByTestId(`import-candidate-genre-0-${IMPORTED_GENRE}`)).toContainText(
    'Новая запись'
  );

  await page.getByTestId('library-import-apply').click();
  await expect(page.getByText('Жанры: создано 1')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Импорт через ИИ' })).toHaveCount(0);

  await page.getByPlaceholder('Поиск по жанру, описанию, ориентиру').fill(IMPORTED_GENRE);
  // Описание ищем внутри строки жанра: тот же текст был в поле ответа мастера,
  // поэтому голый getByText даёт strict-mode violation.
  await expect(page.getByTestId(`library-genre-${IMPORTED_GENRE}`)).toContainText(
    'Жанр про проверку импорта.'
  );
});

test('импорт манеры из ответа внешнего чата добавляет её в «Манеры»', async ({ page }) => {
  await openLibraryPresets(page);

  // Вход «с нуля» — кнопка в шапке: тип берётся из активной под-вкладки.
  await page.getByTestId('library-import-open').click();
  await expect(page.getByTestId('library-import-context')).toContainText('Импорт манер');

  await goToPromptStep(page);
  await page.getByTestId('library-import-response').fill(MANNER_RESPONSE);

  // Кандидат — новая запись: манеры с таким именем в Библиотеке ещё нет.
  await expect(page.getByTestId('import-preview-summary')).toContainText('Принято 1 из 1');
  await expect(page.getByTestId(`import-candidate-preset-0-${IMPORTED_MANNER}`)).toContainText(
    'Новая запись'
  );

  await page.getByTestId('library-import-apply').click();
  await expect(page.getByText('Манеры: создано 1')).toBeVisible();

  // Своя манера сразу в списке и в счётчике: 15 встроенных + 1 своя.
  await expect(page.getByTestId('library-presets-summary')).toContainText('Показано 16 из 16');
  // Имя ищем внутри списка: панель описания печатает его же строкой «Манера: «…»».
  await expect(
    page.getByTestId('library-presets-list').getByText(IMPORTED_MANNER)
  ).toBeVisible();
});

test('обогащение встроенного жанра помечает его бейджем «Обогащён»', async ({ page }) => {
  await openLibraryGenres(page);

  await page.getByPlaceholder('Поиск по жанру, описанию, ориентиру').fill(CATALOG_GENRE);
  const row = page.getByTestId(`library-genre-${CATALOG_GENRE}`);
  await expect(row).toBeVisible();

  await clickDetailAction(
    page,
    `library-genre-row-${CATALOG_GENRE}`,
    'library-genre-detail',
    `library-genre-enrich-${CATALOG_GENRE}`
  );

  // Вход из панели открывает шаг «Как», а не сразу ответ: канал видно и можно
  // сменить, не возвращаясь назад.
  await expect(page.getByRole('heading', { name: 'Импорт через ИИ' })).toBeVisible();
  await expect(page.getByTestId('library-import-context')).toContainText(
    `Обогащение жанра «${CATALOG_GENRE}»`
  );
  await expect(page.getByTestId('library-import-mode-external')).toHaveAttribute(
    'aria-pressed',
    'true'
  );

  await page.getByRole('button', { name: 'Далее' }).click();

  // Шаг «Параметры»: режим обогащения уже выбран.
  await expect(page.getByRole('button', { name: 'Обогатить существующие' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );

  await page.getByRole('button', { name: 'Далее' }).click();
  await page.getByTestId('library-import-response').fill(ENRICH_RESPONSE);

  await page.getByTestId('library-import-apply').click();
  await expect(page.getByText('Жанры: обогащено 1')).toBeVisible();

  await expect(page.getByTestId(`library-genre-enriched-${CATALOG_GENRE}`)).toBeVisible();
  await expect(row).toContainText('Расследование с ясной логикой и уликами.');
});

test('чип мастера ведёт в «Промпт-мастерскую» на под-вкладку жанров', async ({ page }) => {
  await openLibraryGenres(page);

  await page.getByPlaceholder('Поиск по жанру, описанию, ориентиру').fill(CATALOG_GENRE);
  await clickDetailAction(
    page,
    `library-genre-row-${CATALOG_GENRE}`,
    'library-genre-detail',
    `library-genre-enrich-${CATALOG_GENRE}`
  );
  await expect(page.getByRole('heading', { name: 'Импорт через ИИ' })).toBeVisible();

  await page.getByTestId('library-import-workshop').click();

  // Заголовка «Промпт-мастерская» в теле больше нет: раздел называет вкладка.
  await expect(page.getByRole('tab', { name: 'Промпт-мастерская' })).toHaveAttribute(
    'aria-selected',
    'true'
  );
  await expect(page.getByRole('button', { name: 'Промпт жанров' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await expect(page.getByRole('heading', { name: 'Импорт через ИИ' })).toHaveCount(0);
});

test('счётчик «Манеры» согласован с содержимым под-вкладки', async ({ page }) => {
  await openLibrary(page);
  await page.getByRole('button', { name: /^Манеры/ }).click();

  // Счётчик вкладки = встроенные жанровые пресеты (15) + свои из оверлея, и
  // ничего больше. Пустой оверлей даёт 15 — подпись отвечает на вопрос «сколько
  // манер доступно».
  await expect(page.getByTestId('library-tab-count-presets')).toHaveText('15', {
    timeout: 30_000,
  });
  await expect(page.getByTestId('library-presets-summary')).toContainText('Показано 15 из 15');
  // Пустой список пресетов больше не бывает — бывает «своих пока нет».
  await expect(page.getByTestId('library-presets-no-custom')).toBeVisible();
});
