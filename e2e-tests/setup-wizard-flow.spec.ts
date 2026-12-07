import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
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
  await expect(page.getByRole('button', { name: /Шаг 1 из 4/ })).toBeVisible();
}

test('мастер идёт четырьмя шагами, а «Мир» остаётся последним этапом', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openWizard(page);

  // Шага «Этапы и промпты» больше нет: он объединён с «Как работают агенты».
  await expect(page.getByText('Этапы и промпты', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Токены', { exact: true })).toHaveCount(0);

  await page.getByTestId('wizard-title-input').fill('Пепел и звёзды');
  for (let i = 0; i < 2; i += 1) {
    await page.getByRole('button', { name: 'Далее' }).click();
  }
  await expect(page.getByRole('button', { name: /Шаг 3 из 4/ })).toBeVisible();

  // Канал стоит первым: про бесплатный внешний чат автор узнаёт до провайдера.
  await expect(page.getByTestId('wizard-tile-channel')).toBeVisible();
  await expect(page.getByTestId('wizard-tile-provider')).toBeVisible();
  // Температура — «Креативность»: «Тон» остался единственным на шаге 1.
  await expect(page.getByTestId('wizard-tile-creativity')).toBeVisible();
  await expect(page.getByTestId('wizard-tile-stages')).toBeVisible();

  // Пресеты режимов живут только в плитке «Канал»: в «Этапах» второй сетки нет,
  // иначе один вопрос («какой канал») задавался на шаге дважды.
  await expect(page.getByTestId('wizard-channel-free')).toHaveText('Бесплатный');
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

  // Добавление «Критики» ставит её перед «Миром», а не после него.
  await page.getByText('Критика', { exact: true }).click();
  const critique = page.getByTestId('wizard-step-row-critique');
  const world = page.getByTestId('wizard-step-row-world');
  await expect(critique).toBeVisible();

  const critiqueBox = await critique.boundingBox();
  const worldBox = await world.boundingBox();
  expect(critiqueBox).not.toBeNull();
  expect(worldBox).not.toBeNull();
  expect(critiqueBox!.y).toBeLessThan(worldBox!.y);
  await expect(page.getByTestId('wizard-world-last-badge')).toBeVisible();
});

test('шаг «Идея и стиль»: плитки, авторы за кнопкой, сводка под сеткой', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openWizard(page);

  // Шаг читается по тому, как приходит мысль: сразу под названием — идея,
  // логлайн, и только за ней короткие решения (тип, режим).
  await expect(page.getByTestId('wizard-tile-idea')).toBeVisible();
  await expect(page.getByTestId('wizard-tile-mode')).toBeVisible();
  await expect(page.getByTestId('wizard-mode-ai')).toHaveAttribute('aria-checked', 'true');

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
  await expect(page.getByTestId('brief-recognized-count')).toContainText('Распознано 2 из 7');
  await expect(page.getByText('Структура из брифа')).toBeVisible();

  // «6 из 7» без указания, чего нет, бесполезно: недостающие разделы — чипами.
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

test('режим «Я пишу сам» убирает прогон и оставляет только «Мир»', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openWizard(page);

  await page.getByTestId('wizard-title-input').fill('Пепел и звёзды');
  // Режим задаёт стартовую точку: подставляется только «Мир».
  await page.getByTestId('wizard-mode-self').click();
  await expect(page.getByTestId('wizard-mode-self')).toHaveAttribute('aria-checked', 'true');

  await page.getByRole('button', { name: 'Далее' }).click();
  await page.getByRole('button', { name: 'Далее' }).click();
  await expect(page.getByRole('button', { name: /Шаг 3 из 4/ })).toBeVisible();

  await expect(page.getByTestId('wizard-step-row-world')).toBeVisible();
  await expect(page.getByTestId('wizard-step-row-text')).toHaveCount(0);
  await expect(page.getByTestId('wizard-step-row-plan')).toHaveCount(0);
});

test('«Применить этапы» не стирает выбор, а пустой пайплайн не создаёт книгу', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openWizard(page);

  await page.getByTestId('wizard-title-input').fill('Пепел и звёзды');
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

  // Состав стал надмножеством: «План», «Текст» и «Мир» на месте, «Критика»
  // добавилась, «Мир» по-прежнему последний этап.
  await expect(page.getByTestId('wizard-step-row-plan')).toBeVisible();
  await expect(page.getByTestId('wizard-step-row-text')).toBeVisible();
  await expect(page.getByTestId('wizard-step-row-critique')).toBeVisible();
  await expect(page.getByTestId('wizard-world-last-badge')).toBeVisible();

  // Пустой пайплайн создавать нельзя: кнопка завершения на последнем шаге гаснет.
  const removeButtons = page.getByRole('button', { name: /Убрать этап/ });
  while ((await removeButtons.count()) > 0) {
    await removeButtons.first().click();
  }
  await expect(page.getByText('Добавьте хотя бы один этап.')).toBeVisible();

  await page.getByRole('button', { name: 'Далее' }).click();
  await expect(page.getByTestId('wizard-finish')).toBeDisabled();

  // Вернули один этап — кнопка оживает, а расход и канал видны на этом же шаге.
  await page.getByRole('button', { name: 'Назад' }).click();
  await page.getByRole('checkbox', { name: 'Критика' }).click();
  await page.getByRole('button', { name: 'Далее' }).click();
  await expect(page.getByTestId('wizard-finish')).toBeEnabled();
  const cost = page.getByTestId('wizard-launch-cost');
  await expect(cost).toContainText('токенов на главу');
  await expect(cost).toContainText('канал:');
});
