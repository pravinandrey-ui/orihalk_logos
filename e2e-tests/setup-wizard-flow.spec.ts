import { expect, test } from './fixtures/app';
import { type Locator, type Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Мастер настройки книги: четыре шага, плитки вместо «простыни», сводка в потоке
 * и «Мир» всегда последним.
 *
 * Что изменилось и почему тест переписан: шагов было пять, «Провайдеры и тон» и
 * «Этапы и промпты» слились в один («Как работают агенты»), потому что канал и
 * провайдер — одно решение. Шаг «Идея и стиль» стал сеткой плиток: каталог
 * авторов и полный список жанров ушли в диалоги, а липкая сводка — в обычную
 * строку под сеткой (она накрывала поля).
 */

const BOOK: BookFixture = {
  id: 'wizard-flow-book-1',
  title: 'Тихий порт',
  genre: 'Мистика',
  synopsis: 'Книга для проверки мастера настройки.',
  chapters: [
    {
      id: 'wizard-flow-ch-1',
      number: 1,
      title: 'Глава 1: Прилив',
      content: 'Море молчало всю ночь.',
    },
  ],
};

/** Открывает мастер настройки новой книги из раздела «Книги». */
async function openWizard(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Книги', exact: true }).click();
  // `exact`: в пустом списке рядом живёт «Создать первую книгу».
  await page.getByRole('button', { name: 'Создать книгу', exact: true }).click();
  await page.getByTestId('create-book-mode-wizard').click();
  await page.getByTestId('create-book-open-wizard').click();
  await expect(page.getByTestId('wizard-title-input')).toBeVisible();
}

async function openWizardFromChoice(page: Page): Promise<void> {
  await page.getByTestId('create-book-mode-wizard').click();
  await page.getByTestId('create-book-open-wizard').click();
  await expect(page.getByTestId('wizard-title-input')).toBeVisible();
}

test('авторский режим по умолчанию и после сброса — для книги, рассказа и сборника', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await page.getByRole('button', { name: 'Книги', exact: true }).click();

  // Книга: дефолт self, после выбора AI и закрытия мастер открывается снова с self.
  await page.getByRole('button', { name: 'Создать книгу', exact: true }).click();
  await openWizardFromChoice(page);
  await expect(page.getByTestId('wizard-mode-self')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('wizard-mode-ai').click();
  await expect(page.getByTestId('wizard-mode-ai')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('dialog-close').click();

  await page.getByRole('button', { name: 'Создать книгу', exact: true }).click();
  await openWizardFromChoice(page);
  await expect(page.getByTestId('wizard-mode-self')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('dialog-close').click();

  // Рассказ: вход из пустого раздела «Рассказы» тоже стартует с self.
  await page.getByRole('button', { name: 'Рассказы', exact: true }).click();
  await page.getByRole('button', { name: 'Создать рассказ', exact: true }).click();
  await openWizardFromChoice(page);
  await expect(page.getByTestId('wizard-mode-self')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('wizard-mode-ai').click();
  await page.getByTestId('dialog-close').click();
  await page.getByRole('button', { name: 'Создать рассказ', exact: true }).click();
  await openWizardFromChoice(page);
  await expect(page.getByTestId('wizard-mode-self')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('dialog-close').click();

  // Сборник: то же правило для входа «Начать сборник».
  await page.getByTestId('projects-filter-collections').click();
  await page.getByRole('button', { name: 'Начать сборник', exact: true }).click();
  await openWizardFromChoice(page);
  await expect(page.getByTestId('wizard-mode-self')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('wizard-mode-ai').click();
  await page.getByTestId('dialog-close').click();
  await page.getByRole('button', { name: 'Начать сборник', exact: true }).click();
  await openWizardFromChoice(page);
  await expect(page.getByTestId('wizard-mode-self')).toHaveAttribute('aria-checked', 'true');
});

/**
 * «▶» — не действие: вперёд пускает только «Далее». Раньше это была
 * disabled-кнопка с aria-label перехода — скринридер обещал шаг, а клавиатура
 * не могла даже поставить на него фокус. Теперь это информационный значок.
 */
test('степпер: «▶» фокусируется с клавиатуры и объясняется тултипом', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openWizard(page);
  await page.getByTestId('wizard-mode-ai').click();

  const next = page.getByTestId('wizard-neighbor-next');
  await expect(next).toBeVisible();
  await expect(next).toHaveJSProperty('tagName', 'SPAN');
  await expect(next).toHaveAttribute('role', 'img');
  await expect(next).toHaveAttribute('tabindex', '0');
  await expect(next).toHaveAttribute('aria-label', /Следующий шаг: .+Далее/);
  expect(await page.getByRole('button', { name: /Следующий шаг/ }).count()).toBe(0);

  // Фокус приходит Tab-ами: только так включается :focus-visible и тултип.
  for (let step = 0; step < 60; step += 1) {
    if (await next.evaluate(el => el === document.activeElement)) break;
    await page.keyboard.press('Tab');
  }
  await expect(next).toBeFocused();
  const describedBy = await next.getAttribute('aria-describedby');
  expect(describedBy).toBeTruthy();
  for (const id of (describedBy ?? '').split(/\s+/).filter(Boolean)) {
    await expect(page.locator(`[id="${id}"]`)).toHaveCount(1);
  }
  const tooltip = page.getByRole('tooltip', { name: /Дальше/ });
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toContainText('Дальше');

  await page.keyboard.press('Tab');
  await expect(next).not.toBeFocused();
});

/**
 * Выбранный и невыбранный чип жанра: в «Глубине» старые `border-zinc-200` и
 * `bg-white` давали светлую рамку и подложку. Сравниваем вычисленные цвета с
 * эталоном семантических классов в той же теме.
 */
async function mountGenreChip(page: Page, theme: string): Promise<Locator> {
  await seedBook(page, BOOK);
  await page.addInitScript(value => {
    window.localStorage.setItem('orichalc-logos-theme', value);
  }, theme);
  await gotoApp(page);
  await openWizard(page);
  await page.getByTestId('wizard-details-toggle').click();
  await page.getByTestId('wizard-genres-pick').click();
  await expect(page.getByTestId('genre-picker-dialog')).toBeVisible();
  return page.getByTestId('genre-dialog-item-Мистика');
}

/** Читает вычисленные поверхность и рамку чипа вместе с эталоном классов. */
function readChipSurface(el: Element, isSelected: boolean) {
  const style = getComputedStyle(el);
  const probe = document.createElement('div');
  probe.className = el.className;
  if (!isSelected) {
    // Невыбранный чип может получить дополнительную рамку фокуса — снимаем
    // её у эталона, чтобы сравнить базовую поверхность.
    probe.classList.remove('border-zinc-300', 'dark:border-zinc-700');
  }
  document.body.appendChild(probe);
  const expected = getComputedStyle(probe);
  const result = {
    top: style.borderTopColor,
    bg: style.backgroundColor,
    expectedTop: expected.borderTopColor,
    expectedBg: expected.backgroundColor,
  };
  probe.remove();
  return result;
}

async function genreChipSurface(button: Locator, selected: boolean) {
  if (selected) await button.click();
  const row = button.locator('xpath=..');
  // У строки `transition-colors`: во время перехода computed-цвет — ни старый,
  // ни новый. Ждём состояния, а не времени.
  await expect
    .poll(() => row.evaluate(readChipSurface, selected).then(s => s.top === s.expectedTop))
    .toBe(true);
  return row.evaluate(readChipSurface, selected);
}

for (const [theme, label] of [
  ['light', 'светлой теме'],
  ['dark', 'тёмной теме'],
  ['depth', '«Глубине»'],
] as const) {
  test(`${label}: чип жанра берёт семантические рамку и поверхность`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const button = await mountGenreChip(page, theme);
    for (const selected of [false, true]) {
      const surface = await genreChipSurface(button, selected);
      expect(surface.top).toBe(surface.expectedTop);
      // В «Глубине» выбранный чип может получить стеклянную поверхность панели
      // вместо плоского bg-muted — важно, что она тёмная, а не белая.
      if (!(selected && theme === 'depth')) {
        expect(surface.bg).toBe(surface.expectedBg);
      }
      if (theme !== 'light') {
        // Акцентная рамка выбранного чипа в «Глубине» светлая по замыслу —
        // проверяем, что ею не стала белая рамка, а поверхность осталась тёмной.
        const rgb = surface.bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        expect(rgb, `цвет ${surface.bg} должен разбираться`).not.toBeNull();
        const [r, g, b] = rgb!.slice(1).map(Number);
        expect(0.2126 * r + 0.7152 * g + 0.0722 * b).toBeLessThan(180);
        expect(surface.top).not.toMatch(/255,\s*255,\s*255/);
        expect(surface.top).not.toMatch(/^oklab\(1(?:\.0+)?[\s)]/);
      }
    }
  });
}

/** У поля «Свой жанр» было только заполнение — собственного доступного имени нет. */
test('диалог жанров: поле «Свой жанр» читается по имени, а не по placeholder', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openWizard(page);
  await page.getByTestId('wizard-details-toggle').click();
  await page.getByTestId('wizard-genres-pick').click();

  const dialog = page.getByTestId('genre-picker-dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Свой жанр' }).click();
  const field = dialog.getByRole('textbox', { name: 'Свой жанр', exact: true });
  await expect(field).toBeVisible();
  const id = await field.getAttribute('id');
  expect(id).toBeTruthy();
  await expect(dialog.locator(`label[for="${id}"]`)).toHaveCount(1);
  await field.fill('Ситком в космосе');
  await expect(field).toHaveValue('Ситком в космосе');
});

test('мастер идёт четырьмя шагами, а «Мир» остаётся последним этапом', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openWizard(page);

  // Шага «Этапы и промпты» больше нет: он объединён с «Как работают агенты».
  await expect(page.getByText('Этапы и промпты', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Токены', { exact: true })).toHaveCount(0);

  // По умолчанию мастер открыт в авторском режиме; полный контур — явный выбор.
  await expect(page.getByTestId('wizard-mode-self')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('wizard-title-input').fill('Пепел и звёзды');
  await page.getByTestId('wizard-mode-ai').click();
  for (let i = 0; i < 2; i += 1) {
    await page.getByRole('button', { name: 'Далее' }).click();
  }
  await expect(page.getByRole('button', { name: /Шаг 3 из 4/ })).toBeVisible();

  // Канал стоит первым: про внешний чат автор узнаёт до провайдера.
  await expect(page.getByTestId('wizard-tile-channel')).toBeVisible();
  await expect(page.getByTestId('wizard-tile-provider')).toBeVisible();
  // Температура — «Креативность»: «Тон» остался единственным на шаге 1.
  await expect(page.getByTestId('wizard-tile-creativity')).toBeVisible();
  await expect(page.getByTestId('wizard-tile-stages')).toBeVisible();

  // Пресеты режимов живут только в плитке «Канал»: в «Этапах» второй сетки нет,
  // иначе один вопрос («какой канал») задавался на шаге дважды.
  await expect(page.getByTestId('wizard-channel-free')).toHaveText('Внешний чат');
  await expect(
    page.getByTestId('wizard-tile-stages').getByRole('button', { name: 'Премиум' })
  ).toHaveCount(0);

  // У «Мира» вместо стрелок — бейдж «последний этап».
  await expect(page.getByTestId('wizard-world-last-badge')).toBeVisible();

  // Ссылок вперёд внутри шагов нет: вперёд ведёт только «Далее» (и главная
  // кнопка на последнем шаге), иначе ссылка обходила проверку обязательного
  // поля — так и получался прыжок на два шага без названия.
  await expect(page.getByTestId('wizard-open-stages')).toHaveCount(0);
  await expect(page.getByTestId('wizard-prompt-adaptation-link')).toHaveCount(0);

  // Полный контур «ИИ пишет» — пять этапов сразу, «Мир» последним.
  for (const step of ['plan', 'text', 'critique', 'revision', 'world'] as const) {
    await expect(page.getByTestId(`wizard-step-row-${step}`)).toBeVisible();
  }
  const critique = page.getByTestId('wizard-step-row-critique');
  const revision = page.getByTestId('wizard-step-row-revision');
  const world = page.getByTestId('wizard-step-row-world');

  const critiqueBox = await critique.boundingBox();
  const revisionBox = await revision.boundingBox();
  const worldBox = await world.boundingBox();
  expect(critiqueBox).not.toBeNull();
  expect(revisionBox).not.toBeNull();
  expect(worldBox).not.toBeNull();
  // Сетка в два ряда: «Критика» выше, «Ревизия» и «Мир» — в одном ряду, но
  // «Ревизия» левее: «Мир» последний и по порядку, и по положению.
  expect(critiqueBox!.y).toBeLessThan(worldBox!.y);
  expect(revisionBox!.x).toBeLessThan(worldBox!.x);
  await expect(page.getByTestId('wizard-world-last-badge')).toBeVisible();
});

test('шаг «Идея и стиль»: плитки, авторы за кнопкой, сводка под сеткой', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openWizard(page);
  // Полный шаг «Идея и стиль» принадлежит режимам с ИИ.
  await page.getByTestId('wizard-mode-ai').click();

  // Шаг читается по тому, как приходит мысль: сразу под названием — идея,
  // логлайн, и только за ней короткие решения (тип, режим).
  await expect(page.getByTestId('wizard-tile-idea')).toBeVisible();
  await expect(page.getByTestId('wizard-tile-mode')).toBeVisible();
  await expect(page.getByTestId('wizard-mode-ai')).toHaveAttribute('aria-checked', 'true');
  const modeTile = page.getByTestId('wizard-tile-mode');
  await expect(modeTile).toContainText('Я пишу сам');
  await expect(modeTile).toContainText('Мне помогает ИИ');
  await expect(modeTile).toContainText('ИИ пишет');
  await expect(modeTile).toContainText('ИИ создаёт черновик по вашим материалам');
  // Дисклеймер «мусор на входе — мусор на выходе» живёт в мастере один раз.
  const disclaimer = page.getByTestId('wizard-ai-disclaimer');
  await expect(disclaimer).toBeVisible();
  await expect(disclaimer).toContainText('Хорошая книга начинается с автора');
  await expect(disclaimer).toContainText('ИИ — инструмент, а не человек');
  await expect(disclaimer).toContainText('мусор на входе — мусор на выходе');

  const ideaBox = await page.getByTestId('wizard-tile-idea').boundingBox();
  const modeBox = await page.getByTestId('wizard-tile-mode').boundingBox();
  expect(ideaBox).not.toBeNull();
  expect(modeBox).not.toBeNull();
  expect(ideaBox!.y).toBeLessThan(modeBox!.y);

  // Манеры в шаге не висят: в плитке один чип, выбор — в диалоге за кнопкой.
  // Обе плитки зовут одинаково — «Выбрать»: различие несут заголовок и сводка.
  await expect(page.getByTestId('wizard-genres-pick')).toHaveText('Выбрать');
  await expect(page.getByTestId('wizard-manner-pick')).toHaveText('Выбрать');
  await page.getByTestId('wizard-manner-pick').click();

  // Манера — один список (парные жанрам → остальные жанровые → свои) и панель
  // операторов: ни весов, ни комбинации авторов.
  await expect(page.getByTestId('style-picker-dialog')).toBeVisible();
  const picker = page.getByTestId('manner-picker-list');
  await expect(picker).toBeVisible();
  await expect(page.getByTestId('manner-picker-current')).toHaveText('Манера не выбрана');

  // Применяем первую манеру списка — текущая строка меняется, панель показывает
  // операторы и «Избегать».
  const firstRow = picker.locator('[data-testid^="manner-picker-row-"]').first();
  await firstRow.getByRole('button', { name: /Применить/ }).click();
  await expect(page.getByTestId('manner-picker-current')).toContainText('Манера: «');
  await expect(page.getByTestId('style-picker-dialog')).toContainText('Избегать');

  await page.getByTestId('style-dialog-done').click();
  await expect(page.getByTestId('style-picker-dialog')).toHaveCount(0);

  // Жанры — один диалог: вкладки «Популярные» / «Все по семействам».
  await page.getByTestId('wizard-genres-pick').click();
  await expect(page.getByTestId('genre-picker-dialog')).toBeVisible();
  await expect(page.getByTestId('genre-dialog-tab-popular')).toBeVisible();
  await expect(page.getByTestId('genre-dialog-tab-families')).toBeVisible();

  // Панель описания: имя жанра один раз — в шапке панели, ниже описание,
  // ориентиры и сведённые синонимы (данные из справочника, без новых записей).
  await page.getByRole('button', { name: 'Что такое Мистика' }).click();
  await expect(page.getByTestId('genre-dialog-info-name')).toHaveText('Мистика');
  await expect(page.getByTestId('genre-dialog-info-name')).toHaveCount(1);
  const genreDialog = page.getByTestId('genre-picker-dialog');
  await expect(genreDialog).toContainText('Ориентиры');
  await expect(genreDialog).toContainText('Сведённые синонимы и поджанры');

  await page.getByTestId('genre-dialog-done').click();

  // Сводка — обычная строка под сеткой плиток, а не липкая плашка. Название в
  // ней — **статус**, а не копия ввода: значение стоит в поле, где его правят.
  const summary = page.getByTestId('wizard-summary-line');
  await expect(summary).toBeVisible();
  await expect(summary).toContainText('Не задано');
  const tiles = page.getByTestId('wizard-tile-idea');
  const tilesBox = await tiles.boundingBox();
  const summaryBox = await summary.boundingBox();
  expect(tilesBox).not.toBeNull();
  expect(summaryBox).not.toBeNull();
  // Сводка идёт ниже плитки «Идея», то есть в потоке разметки.
  expect(summaryBox!.y).toBeGreaterThan(tilesBox!.y);

  // «Идея» развёрнута по умолчанию: это главный текст шага.
  await expect(page.getByTestId('wizard-tile-idea')).toHaveAttribute('data-open', 'true');
});

test('шаг «Идея и стиль»: статусы плиток вместо копии ввода', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openWizard(page);
  await page.getByTestId('wizard-mode-ai').click();

  // «Аудитории» больше нет: возраст и предупреждения — две плитки, а ожидания
  // читателя переехали в «Тон и пожелания» (они про голос книги, не про возраст).
  await expect(page.getByTestId('wizard-tile-audience')).toHaveCount(0);
  await expect(page.getByTestId('wizard-tile-age')).toBeVisible();
  await expect(page.getByTestId('wizard-tile-warnings')).toBeVisible();

  const toneTile = page.getByTestId('wizard-tile-tone');
  await expect(toneTile).toBeVisible();
  await expect(toneTile).toContainText('Не задано');
  // Тон — поле с переносом и счётчиком, а не одна строка: длинная мысль не
  // обрезается на середине слова.
  await expect(page.getByTestId('wizard-tone-input')).toHaveJSProperty('tagName', 'TEXTAREA');
  await page.getByTestId('wizard-tone-input').fill('Короткие рубленые фразы, ирония героя');
  await expect(toneTile).toContainText('Задано');
  await expect(page.getByTestId('wizard-tone-input-counter')).toContainText('/ 200');

  // Возраст — короткие сегменты, полная подпись в `title`: она уходит в промпт,
  // но в сегменте не влезала и обрезалась.
  const ageTile = page.getByTestId('wizard-tile-age');
  await expect(ageTile).toContainText('Не задано');
  await expect(page.getByTestId('wizard-age-ya')).toHaveText('Юношеская');
  await expect(page.getByTestId('wizard-age-ya')).toHaveAttribute('title', 'Юношеская (YA)');
  await page.getByTestId('wizard-age-ya').click();
  await expect(ageTile).toContainText('Юношеская (YA)');

  // Предупреждения — чипы своей плитки и счётчик в сводке.
  const warningsTile = page.getByTestId('wizard-tile-warnings');
  await expect(warningsTile).toContainText('Не задано');
  await page.getByTestId('content-warning-Насилие').click();
  await expect(warningsTile).toContainText('1 предупреждение');
  await expect(page.getByTestId('content-warning-Насилие')).toHaveAttribute('aria-pressed', 'true');
});

test('шаг «Запуск»: переключатель источника и авторазбор замысла без кнопок', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openWizard(page);
  await page.getByTestId('wizard-mode-ai').click();

  await page.getByTestId('wizard-title-input').fill('Пепел и звёзды');
  for (let i = 0; i < 3; i += 1) {
    await page.getByRole('button', { name: 'Далее' }).click();
  }
  await expect(page.getByRole('button', { name: /Шаг 4 из 4/ })).toBeVisible();

  // Смена шага возвращает к заголовку шага, а не в середину длинного тела:
  // заголовок последнего шага виден без прокрутки.
  await expect(page.getByRole('heading', { name: /Запуск/ }).first()).toBeInViewport();

  // Блок «Структура» говорит фактами и не предлагает вернуться на шаг назад.
  await expect(page.getByTestId('wizard-structure-fact')).toBeVisible();
  await expect(page.getByTestId('wizard-structure-edit-plan')).toHaveCount(0);

  // Без ключа провайдера по умолчанию выбран внешний чат.
  const externalTab = page.getByTestId('brief-source-external');
  const apiTab = page.getByTestId('brief-source-api');
  await expect(externalTab).toHaveAttribute('aria-pressed', 'true');

  const answer = page.getByPlaceholder(/Вставьте ответ модели или напишите замысел/);
  await expect(answer).toBeVisible();

  // Разбор замысла идёт сам: в блоке брифа ни одной кнопки «Разобрать» нет.
  // (У структуры книги своя кнопка «Разобрать заново» — поэтому область сужаем.)
  await expect(
    page.getByTestId('brief-chat-assist').getByRole('button', { name: /Разобрать/ })
  ).toHaveCount(0);

  await answer.fill('## КОНФЛИКТ\nМесть за отца\n\n## ФИНАЛ\nГерой прощает');
  await expect(page.getByTestId('brief-recognized-count')).toContainText('Распознано 2 из 11');
  await expect(page.getByText('Структура из брифа')).toBeVisible();

  // «10 из 11» без указания, чего нет, бесполезно: недостающие разделы — чипами.
  const missing = page.getByTestId('wizard-missing-brief-sections');
  await expect(missing).toBeVisible();
  await expect(missing).toContainText('Не распознано в замысле');
  await expect(missing).toContainText('Персонажи');
  await expect(missing).toContainText('Локации');

  // Режим API: без ключа кнопка не работает и есть подсказка про внешний чат.
  await apiTab.click();
  await expect(apiTab).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('brief-source-api-panel')).toBeVisible();
  await expect(page.getByText(/Нет ключа провайдера — переключитесь на внешний чат/)).toBeVisible();

  // Возврат во внешний чат: промпт и поле ответа на месте.
  await externalTab.click();
  await expect(page.getByText('Промпт для внешнего чата')).toBeVisible();
  await expect(answer).toHaveValue(/## КОНФЛИКТ/);
});

test('факт структуры не обещает архитектора во внешнем канале без ответа', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openWizard(page);
  await page.getByTestId('wizard-mode-ai').click();

  await page.getByTestId('wizard-title-input').fill('Пепел и звёзды');
  await page.getByRole('button', { name: 'Далее' }).click();
  // Структуру просим явно: по умолчанию мастер строит планы по ходу.
  await page.getByTestId('wizard-outline-agent').click();
  for (let i = 0; i < 2; i += 1) {
    await page.getByRole('button', { name: 'Далее' }).click();
  }

  const fact = page.getByTestId('wizard-structure-fact');
  await expect(fact).toBeVisible();
  // Без ключа канал архитектора — внешний. Ответ ещё не вставлен и не разобран,
  // поэтому обещания «соберёт архитектор» быть не должно: его не вызовут.
  await expect(page.getByTestId('wizard-structure-channel-external')).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await expect(fact).toContainText('Внешний чат');
  await expect(fact).toContainText('не разобран');
  await expect(fact).not.toContainText('Структуру соберёт');

  // API без ключа — тоже не обещание: структура не соберётся ни там, ни там.
  await page.getByTestId('wizard-structure-channel-api').click();
  await expect(fact).toContainText('нет API-ключа');
  await expect(fact).not.toContainText('Структуру соберёт');
});

test('режим «Я пишу сам» — один короткий экран без ИИ-полей и числа глав', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openWizard(page);

  await page.getByTestId('wizard-title-input').fill('Пепел и звёзды');
  // Авторский режим — дефолт: один шаг, без полного опроса.
  await expect(page.getByTestId('wizard-mode-self')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('button', { name: /Шаг 1 из 1/ })).toBeVisible();
  await expect(page.getByTestId('wizard-tile-idea')).toHaveCount(0);
  await expect(page.getByTestId('wizard-prompt-set')).toHaveCount(0);
  await expect(page.getByTestId('wizard-chapter-count')).toHaveCount(0);
  await expect(page.getByTestId('wizard-finish')).toBeVisible();

  // «Детали» свёрнуты по умолчанию: жанр и идея необязательны.
  await expect(page.getByTestId('wizard-details')).toHaveCount(0);
  await page.getByTestId('wizard-details-toggle').click();
  await expect(page.getByTestId('wizard-details')).toBeVisible();
  await expect(page.getByTestId('wizard-genres-pick')).toBeVisible();
  await expect(page.getByTestId('wizard-synopsis-input')).toBeVisible();

  // Переключились в ИИ-режим — появились четыре шага; вернулись в авторский —
  // снова один экран.
  await page.getByTestId('wizard-mode-ai').click();
  await expect(page.getByRole('button', { name: /Шаг 1 из 4/ })).toBeVisible();
  await page.getByTestId('wizard-mode-self').click();
  await expect(page.getByRole('button', { name: /Шаг 1 из 1/ })).toBeVisible();
  await expect(page.getByTestId('wizard-finish')).toBeVisible();
});

test('новый рассказ: по умолчанию «Я пишу сам», в «ИИ пишет» — полный контур', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openWizard(page);

  await page
    .getByRole('radiogroup', { name: 'Тип произведения' })
    .getByRole('radio', { name: 'Рассказ', exact: true })
    .click();
  // Тип не меняет авторский дефолт.
  await expect(page.getByTestId('wizard-mode-self')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('wizard-mode-ai').click();
  await expect(page.getByTestId('wizard-mode-ai')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('wizard-title-input').fill('Пепел и звёзды');
  for (let i = 0; i < 2; i += 1) {
    await page.getByRole('button', { name: 'Далее' }).click();
  }
  await expect(page.getByRole('button', { name: /Шаг 3 из 4/ })).toBeVisible();

  for (const step of ['plan', 'text', 'critique', 'revision', 'world'] as const) {
    await expect(page.getByTestId(`wizard-step-row-${step}`)).toBeVisible();
  }
  await expect(page.getByTestId('wizard-world-last-badge')).toBeVisible();
  // Канал — выбор автора: дефолт мастера остаётся прежним, полный контур его
  // не перезаписывает.
  await expect(page.getByTestId('wizard-channel-free')).toBeVisible();
});

test('быстрый клик «Создать» берёт актуальный разбор, а не состояние до debounce', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openWizard(page);
  await page.getByTestId('wizard-mode-ai').click();

  await page.getByTestId('wizard-title-input').fill('Пепел и звёзды');
  for (let i = 0; i < 3; i += 1) {
    await page.getByRole('button', { name: 'Далее' }).click();
  }

  // Счётчик показывает разбор по живому тексту, а состояние в мастере кладётся
  // с паузой 500 мс. Нажимаем «Создать» сразу после вставки — до этой паузы.
  const answer = page.getByPlaceholder(/Вставьте ответ модели или напишите замысел/);
  await answer.fill(
    '## КОНФЛИКТ\nМесть за отца\n\n## ФИНАЛ\nГерой прощает'
  );
  await expect(page.getByTestId('brief-recognized-count')).toContainText('Распознано 2 из 11');
  await page.getByTestId('wizard-finish').click();

  // Прежний гейт спрашивал «Замысел не разобран» рядом с «распознан» — теперь
  // в завершение уходит тот же живой разбор, что показывает счётчик.
  await expect(page.getByText('Замысел не разобран', { exact: true })).toHaveCount(0);
  const gate = page.getByRole('button', { name: 'Создать всё равно' });
  if (await gate.count()) await gate.click();
  await expect(page.getByTestId('wizard-finish')).toHaveCount(0, { timeout: 30_000 });
});

test('«Применить этапы» не стирает выбор, а пустой пайплайн не создаёт книгу', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openWizard(page);

  await page.getByTestId('wizard-title-input').fill('Пепел и звёзды');
  // Полный контур для проверки подсказки жанра — явный режим «ИИ пишет».
  await page.getByTestId('wizard-mode-ai').click();
  for (let i = 0; i < 2; i += 1) {
    await page.getByRole('button', { name: 'Далее' }).click();
  }

  // Подсказка контура стоит рядом со списком, который меняет: шаг «Идея и стиль»
  // за этапами больше не ходит — там остался только переход-ссылка.
  await expect(page.getByTestId('wizard-apply-stage-hint')).toBeVisible();

  // Автор снял «План» руками: это его решение, и рекомендованный контур жанра
  // его не отменяет — «Применить этапы» дополняет состав, а не заменяет.
  await page.getByRole('button', { name: 'Убрать этап «План»' }).click();
  await expect(page.getByTestId('wizard-step-row-plan')).toHaveCount(0);

  await page.getByTestId('wizard-apply-stage-hint').click();
  await expect(page.getByText(/Добавлены этапы/)).toBeVisible();

  // Состав снова полный: «План» вернулся, «Текст», «Критика» и «Мир» на месте,
  // «Мир» по-прежнему последний этап.
  await expect(page.getByTestId('wizard-step-row-plan')).toBeVisible();
  await expect(page.getByTestId('wizard-step-row-text')).toBeVisible();
  await expect(page.getByTestId('wizard-step-row-critique')).toBeVisible();
  await expect(page.getByTestId('wizard-world-last-badge')).toBeVisible();

  // Пустой набор этапов больше не запирает мастер: он означает ручное письмо,
  // а при создании получает безопасный минимум «Мир».
  const removeButtons = page.getByRole('button', { name: /Убрать этап/ });
  while ((await removeButtons.count()) > 0) {
    await removeButtons.first().click();
  }
  await expect(page.getByText('Добавьте хотя бы один этап.')).toBeVisible();

  await page.getByRole('button', { name: 'Далее' }).click();
  await expect(page.getByTestId('wizard-finish')).toBeEnabled();

  // Вернули один этап — кнопка оживает, а расход и канал видны на этом же шаге.
  await page.getByRole('button', { name: 'Назад' }).click();
  await page.getByRole('checkbox', { name: 'Критика' }).click();
  await page.getByRole('button', { name: 'Далее' }).click();
  await expect(page.getByTestId('wizard-finish')).toBeEnabled();
  const cost = page.getByTestId('wizard-launch-cost');
  await expect(cost).toContainText('токенов на главу');
  await expect(cost).toContainText('канал:');
});
