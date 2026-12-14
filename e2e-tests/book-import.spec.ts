import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { STORAGE_KEYS } from '../src/utils/storageKeys';
import {
  gotoApp,
  readIndexedDbValue,
  readRecordValue,
  registerStorageCleanup,
  seedBook,
} from './fixtures/book';
import {
  HTML_BOOK,
  IMPORT_BOOK,
  LONG_PARAGRAPH,
  MANUSCRIPT,
  importDialog,
  openImport,
  parseFile,
  pasteAnswer,
  reachExternalAnalysis,
} from './fixtures/import';

/** Свой жанр импорта: канонический справочник такого не знает. */
const CUSTOM_GENRE = 'Тихая притча';

/**
 * Импорт сторонней книги: файл → главы → стиль → книга в библиотеке.
 *
 * Шаг «Анализ» проверяется отдельным спеком (`book-import-analysis.spec.ts`):
 * у него своя тема — закреплённая панель и замечания, — а этот файл держит
 * остальной путь мастера.
 *
 * Шаг «Главы» по умолчанию открывается текстовой разметкой: список глав — это
 * второй вид той же модели, поэтому проверки числа глав идут по счётчику
 * (`book-import-chapter-count`), а список включается явно.
 */

const dialog = (page: Page) => importDialog(page);

test('шапка модалки: иконка и название на одной линии', async ({ page }) => {
  await seedBook(page, IMPORT_BOOK);
  await gotoApp(page);
  await openImport(page);

  const icon = dialog(page).getByTestId('modal-header-icon');
  const title = dialog(page).getByRole('heading', { name: 'Импорт книги из файла' });
  await expect(icon).toBeVisible();
  await expect(title).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  // Radix въезжает в кадр; до конца анимации boundingBox отрицательный, и
  // проверка «на одной линии» ловит не вёрстку, а первый кадр. Ждём, пока
  // шапка окажется на экране, а не «через N мс».
  await expect
    .poll(async () => (await icon.boundingBox())?.x ?? -1)
    .toBeGreaterThan(0);

  // Термин интерфейса: рукопись «сторонняя», а не «чужая».
  await expect(dialog(page)).toContainText('Сторонняя рукопись');

  const iconBox = await icon.boundingBox();
  const titleBox = await title.boundingBox();

  expect(iconBox).not.toBeNull();
  expect(titleBox).not.toBeNull();
  if (!iconBox || !titleBox) return;

  // Иконка слева от названия и по вертикали пересекается с ним: «над названием» —
  // это когда нижняя граница иконки выше верхней границы заголовка.
  expect(iconBox.x + iconBox.width).toBeLessThanOrEqual(titleBox.x + 1);
  expect(iconBox.y).toBeLessThan(titleBox.y + titleBox.height);
  // Полпикселя — цена метрик текста, а не «заголовок над иконкой».
  expect(titleBox.y).toBeLessThan(iconBox.y + iconBox.height + 3);
});

test('импорт HTML сохраняет названия глав из <h1>', async ({ page }) => {
  await seedBook(page, IMPORT_BOOK);
  await gotoApp(page);
  await openImport(page);
  await parseFile(page, 'Тихий роман.html', 'text/html', HTML_BOOK);

  // Шаг «Главы»: две главы, и у каждой — своё название из `<h1>`.
  await expect(dialog(page).getByTestId('book-import-chapter-count')).toHaveText('2');
  await dialog(page).getByTestId('book-import-view-list').click();
  await expect(dialog(page).getByTestId('book-import-chapters')).toBeVisible();
  const chapters = dialog(page).getByTestId('book-import-chapter');
  await expect(chapters).toHaveCount(2);
  await expect(chapters.nth(0)).toContainText('Глава первая');
  await expect(chapters.nth(1)).toContainText('Глава вторая');
});

test('книга из TXT-файла создаётся оффлайн-каналом и открывается', async ({ page }) => {
  await seedBook(page, IMPORT_BOOK);
  await gotoApp(page);
  await openImport(page);
  await parseFile(page, 'Тихий роман.txt', 'text/plain', MANUSCRIPT);

  // Шаг «Главы»: разделитель `***` внутри главы не создал третью.
  await expect(dialog(page).getByTestId('book-import-chapter-count')).toHaveText('2');

  // Оффлайн-канал: явно выбираем эвристику, чтобы прогон не зависел от ключа API.
  await dialog(page).getByTestId('book-import-channel-heuristic').click();
  // Шаг «Стиль» стоит между главами и анализом: наблюдения считаются по тексту.
  await dialog(page).getByTestId('book-import-to-style').click();
  await expect(dialog(page).getByTestId('book-import-style')).toBeVisible();
  await dialog(page).getByTestId('book-import-start').click();

  // Шаг «Результат»: название книги пришло из имени файла.
  await expect(dialog(page).getByTestId('book-import-title')).toHaveValue('Тихий роман');
  await expect(dialog(page).getByTestId('book-import-synopsis')).not.toHaveValue('');
  // Сводка стиля: автор видит, что именно уедет в промпты продолжения.
  await expect(dialog(page).getByTestId('book-import-style-summary')).toContainText('объём главы');
  // Оффлайн-канал не нашёл замечаний — строки о доставке нет (отчёт пуст).
  await expect(dialog(page).getByTestId('book-import-issues-delivery')).toHaveCount(0);

  await dialog(page).getByTestId('book-import-create').click();

  // Шаг «Готово»: книга записана, провенанс показан.
  await expect(dialog(page).getByTestId('book-import-done')).toBeVisible();
  await expect(dialog(page).getByText('Книга создана')).toBeVisible();
  await expect(dialog(page).getByTestId('book-import-done-style')).toContainText('по тексту');

  // Продолжение доступно прямо с «Готово», без похода в список проектов.
  await dialog(page).getByTestId('book-import-done-continue').click();
  const continueDialog = page.getByRole('dialog', { name: 'Дописать книгу' });
  await expect(continueDialog).toBeVisible();
  await continueDialog.getByRole('button', { name: 'Отмена' }).click();

  // Импортированная книга станет мусором в preview, если её не убрать: id
  // появляется в индексе книг асинхронно, поэтому ждём запись, а не спим.
  await expect
    .poll(async () => (await readIndexedDbValue(page, STORAGE_KEYS.booksIndex)) ?? '')
    .toContain('Тихий роман');
  const indexRaw = await readIndexedDbValue(page, STORAGE_KEYS.booksIndex);
  const created = (JSON.parse(indexRaw ?? '[]') as Array<{ id: string; title: string }>).find(
    entry => entry.title === 'Тихий роман'
  );
  if (created) registerStorageCleanup({ bookIds: [created.id] });

  await dialog(page).getByTestId('book-import-done-open').click();

  // Мастер закрыт, рабочая зона показывает новую книгу.
  await expect(dialog(page)).toHaveCount(0);
  // Название видно в шапке и в дереве глав — берём первое совпадение.
  await expect(page.getByText('Тихий роман', { exact: true }).first()).toBeVisible();
});

test('ручная разметка по тексту: граница ставится, переименовывается и снимается', async ({ page }) => {
  await seedBook(page, IMPORT_BOOK);
  await gotoApp(page);
  await openImport(page);
  await parseFile(page, 'Тихий роман.txt', 'text/plain', MANUSCRIPT);

  // Текст — вид по умолчанию: видны абзацы и врезки границ.
  await expect(dialog(page).getByTestId('book-import-markup')).toBeVisible();
  await expect(dialog(page).getByTestId('book-import-chapter-count')).toHaveText('2');
  await expect(dialog(page).getByTestId('book-import-mark')).toHaveCount(2);

  // Ставим границу на абзац второй главы: глав становится на одну больше.
  const paragraph = dialog(page)
    .getByTestId('book-import-markup-paragraph')
    .filter({ hasText: 'Утром Мария пришла в контору' });
  await paragraph.getByRole('button', { name: 'Начать главу здесь' }).click();
  await expect(dialog(page).getByTestId('book-import-chapter-count')).toHaveText('3');

  // Название правится прямо во врезке границы.
  const lastMark = dialog(page).getByTestId('book-import-mark').last();
  await lastMark.getByTestId('book-import-mark-title').click();
  await lastMark.getByTestId('book-import-mark-title-input').fill('Утро');
  await lastMark.getByTestId('book-import-mark-title-input').press('Enter');
  await expect(lastMark).toContainText('Утро');

  // «Убрать границу» возвращает прежнее число глав.
  await lastMark.getByTestId('book-import-mark-remove').click();
  await expect(dialog(page).getByTestId('book-import-chapter-count')).toHaveText('2');
  await expect(dialog(page).getByTestId('book-import-mark')).toHaveCount(2);
});

/**
 * Рукопись с короткой главой: раньше порог склейки снимал её границу молча, и
 * строка «Глава 2» оставалась в теле соседней главы.
 */
const SHORT_CHAPTER_BOOK = [
  'Глава 1',
  '',
  LONG_PARAGRAPH,
  '',
  'Глава 2',
  '',
  'Короткая сцена без единого лишнего слова.',
  '',
  'Глава 3',
  '',
  LONG_PARAGRAPH,
].join('\n');

test('короткая глава с заголовком сохраняет границу, а заголовок виден в потоке', async ({ page }) => {
  await seedBook(page, IMPORT_BOOK);
  await gotoApp(page);
  await openImport(page);
  await parseFile(page, 'Короткие главы.txt', 'text/plain', SHORT_CHAPTER_BOOK);

  // Политика склейки: заголовок — решение автора, а не порог в 200 знаков.
  await expect(dialog(page).getByTestId('book-import-chapter-count')).toHaveText('3');
  await expect(dialog(page).getByTestId('book-import-mark')).toHaveCount(3);

  // Строка-заголовок не спрятана во врезке: она стоит в тексте как заголовок.
  const headingParagraph = dialog(page)
    .getByTestId('book-import-markup-paragraph')
    .filter({ hasText: 'Глава 2' });
  await expect(headingParagraph).toBeVisible();
  await expect(headingParagraph).toHaveAttribute('data-heading', 'true');
});

test('стихи не теряют текст: книга создаётся из одной главы', async ({ page }) => {
  const poem = [
    'Снег идёт',
    'и не тает',
    'третий день',
    '',
    'Тишина',
    'накрывает',
    'город тенью',
    '',
    'Ветер стих',
    'у крыльца',
    'навсегда',
  ].join('\n');

  await seedBook(page, IMPORT_BOOK);
  await gotoApp(page);
  await openImport(page);
  await parseFile(page, 'Стихи.txt', 'text/plain', poem);

  // Многострочный блок — не заголовок: раньше он съедал текст целиком.
  await expect(dialog(page).getByTestId('book-import-chapter-count')).toHaveText('1');

  await dialog(page).getByTestId('book-import-channel-heuristic').click();
  await dialog(page).getByTestId('book-import-to-style').click();
  await expect(dialog(page).getByTestId('book-import-style')).toBeVisible();
  await dialog(page).getByTestId('book-import-start').click();

  await dialog(page).getByTestId('book-import-create').click();

  // Провенанс считает слова по записанной книге: ноль слов означал бы потерю текста.
  const done = dialog(page).getByTestId('book-import-done');
  await expect(done).toBeVisible();
  await expect(done).toContainText('Глав: 1');
  await expect(done).toContainText(/слов: [1-9]/);
});

test('ручная разметка: заголовок, отмена по Cmd/Ctrl+Z и строгая пересборка с подтверждением', async ({ page }) => {
  await seedBook(page, IMPORT_BOOK);
  await gotoApp(page);
  await openImport(page);
  await parseFile(page, 'Тихий роман.txt', 'text/plain', MANUSCRIPT);

  await expect(dialog(page).getByTestId('book-import-chapter-count')).toHaveText('2');

  const paragraph = dialog(page)
    .getByTestId('book-import-markup-paragraph')
    .filter({ hasText: 'Утром Мария пришла в контору' });

  // «Сделать заголовком» доступно всегда (не на наведении): абзац становится главой.
  await paragraph.getByRole('button', { name: 'Сделать заголовком' }).click();
  await expect(dialog(page).getByTestId('book-import-chapter-count')).toHaveText('3');

  // Отмена правки разметки: ручная работа обратима.
  await page.keyboard.press('Control+z');
  await expect(dialog(page).getByTestId('book-import-chapter-count')).toHaveText('2');

  // Строгая пересборка спрашивает и называет числа, а не стирает работу молча.
  await dialog(page).getByTestId('book-import-rebuild-strict').click();
  const confirm = page.getByTestId('confirm-dialog');
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText('разобранных наборов');
  await page.getByTestId('confirm-dialog-accept').click();

  // Заголовки в этой рукописи явные — строгая пересборка их сохраняет.
  await expect(dialog(page).getByTestId('book-import-chapter-count')).toHaveText('2');

  // «Как распарсил» возвращает разметку разбора, не читая файл заново.
  await dialog(page).getByTestId('book-import-rebuild-parsed').click();
  await expect(page.getByTestId('confirm-dialog')).toBeVisible();
  await page.getByTestId('confirm-dialog-accept').click();
  await expect(dialog(page).getByTestId('book-import-mark')).toHaveCount(2);
});

test('прыжок «К главе» доводит до выбранной главы длинной рукописи', async ({ page }) => {
  const long = Array.from({ length: 40 }, (_entry, index) =>
    [`Глава ${index + 1}`, '', `${LONG_PARAGRAPH} Фрагмент ${index + 1}.`].join('\n')
  ).join('\n\n');

  await seedBook(page, IMPORT_BOOK);
  await gotoApp(page);
  await openImport(page);
  await parseFile(page, 'Сорок глав.txt', 'text/plain', long);

  await expect(dialog(page).getByTestId('book-import-chapter-count')).toHaveText('40');

  // Выбор последней главы из сорока: после прыжка она видна, а не «улетает» в конец.
  await dialog(page).getByTestId('book-import-markup-jump').click();
  await page.getByRole('option', { name: '40. Глава 40' }).click();

  await expect(
    dialog(page).getByTestId('book-import-mark').filter({ hasText: 'Глава 40' })
  ).toBeVisible();
});

test('шаг «Стиль»: наблюдения посчитаны, правка применяется и уезжает в книгу', async ({ page }) => {
  await seedBook(page, IMPORT_BOOK);
  await gotoApp(page);
  await openImport(page);
  await parseFile(page, 'Тихий роман.txt', 'text/plain', MANUSCRIPT);

  // Канал выбирает пользователь: без ключа анализ идёт внешним чатом, поэтому
  // эвристику выбираем явно — тест не должен зависеть от окружения.
  await dialog(page).getByTestId('book-import-channel-heuristic').click();
  await dialog(page).getByTestId('book-import-to-style').click();

  const style = dialog(page).getByTestId('book-import-style');
  await expect(style).toBeVisible();

  // Манера посчитана по тексту: третье лицо, прошедшее время.
  const facts = style.getByTestId('book-import-style-facts');
  await expect(facts).toContainText('третье лицо');
  await expect(facts).toContainText('прошедшее');

  // Объём главы и число глав — из загруженных глав, а не из цели по умолчанию.
  await expect(style.getByTestId('book-import-style-chapters')).toHaveText('2');
  await style.getByTestId('book-import-style-extra-chapters').fill('3');
  await expect(style.getByTestId('book-import-style-chapters')).toHaveText('5');

  // Правило книги правится и попадает в `styleConfig.styleRules`.
  const rule = 'Держать короткие сцены без объяснений.';
  await style.getByTestId('book-import-style-rule-input').fill(rule);
  await style.getByTestId('book-import-style-rule-add').click();
  await expect(style).toContainText(rule);

  await dialog(page).getByTestId('book-import-start').click();
  await expect(dialog(page).getByTestId('book-import-title')).toBeVisible();
  await dialog(page).getByTestId('book-import-create').click();
  await expect(dialog(page).getByTestId('book-import-done')).toBeVisible();

  // Запись в хранилище: манера и объёмные ориентиры действительно в книге.
  await expect
    .poll(async () => (await readIndexedDbValue(page, STORAGE_KEYS.booksIndex)) ?? '', {
      timeout: 10_000,
    })
    .toContain('Тихий роман');
  const indexRaw = await readIndexedDbValue(page, STORAGE_KEYS.booksIndex);
  const created = (JSON.parse(indexRaw ?? '[]') as Array<{ id: string; title: string }>).find(
    entry => entry.title === 'Тихий роман'
  );
  expect(created).toBeTruthy();
  if (!created) return;
  registerStorageCleanup({ bookIds: [created.id] });

  await expect
    .poll(() => readRecordValue(page, 'books', created.id), { timeout: 10_000 })
    .toContain(rule);
  const record = await readRecordValue(page, 'books', created.id);
  expect(record).toContain('chapterWordRange');
  expect(record).toContain('"targetChapterCount":5');
  // Провенанс: манера пришла из текста, без модели.
  expect(record).toContain('"styleSource":"heuristic"');
});

test('перезагрузка возвращает к разбору: «Продолжить» открывает тот же шаг', async ({ page }) => {
  await seedBook(page, IMPORT_BOOK);
  registerStorageCleanup({ dbKeys: [STORAGE_KEYS.bookImportDraft] });
  await gotoApp(page);
  await openImport(page);

  // Доходим до шага «Анализ» и разбираем единственный набор внешним ответом.
  await reachExternalAnalysis(page, 'Тихий роман.txt', MANUSCRIPT);

  await pasteAnswer(
    page,
    JSON.stringify({
      chapterSummaries: [
        { number: 1, summary: 'Мария возвращается в город.' },
        { number: 2, summary: 'Разговор в конторе.' },
      ],
    })
  );
  await expect(dialog(page).getByTestId('book-import-window').first()).toHaveAttribute(
    'data-state',
    'done'
  );

  // Черновик уходит на диск отложенно — ждём запись, а не время.
  await expect
    .poll(async () => (await readIndexedDbValue(page, STORAGE_KEYS.bookImportDraft)) ?? '')
    .toContain('chapterSummaries');

  await page.reload();
  await expect(page.getByTestId('boot-splash')).toHaveCount(0, { timeout: 60_000 });

  await openImport(page);
  const banner = dialog(page).getByTestId('book-import-draft-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('Продолжить разбор');
  await expect(banner).toContainText('разобрано 1 из 1');

  await dialog(page).getByTestId('book-import-draft-resume').click();
  await expect(dialog(page).getByTestId('book-import-answer-panel')).toBeVisible();
  await expect(dialog(page).getByTestId('book-import-window').first()).toHaveAttribute(
    'data-state',
    'done'
  );
  await expect(dialog(page).getByTestId('book-import-progress')).toContainText('разобрано 1 из 1');
});

test('без ответа «Паспорта книги» метаданные заполняются вручную, разбор сохраняется', async ({
  page,
}) => {
  registerStorageCleanup({ dbKeys: [STORAGE_KEYS.bookImportDraft] });
  await seedBook(page, IMPORT_BOOK);
  await gotoApp(page);
  await openImport(page);
  await reachExternalAnalysis(page, 'Тихий роман.txt', MANUSCRIPT);

  // Разобрали пачку, но ответ с метаданными не принимали: «К результату»
  // заблокирован, а «Начать заново» не единственный выход.
  const summary = 'Мария возвращается в город.';
  await pasteAnswer(
    page,
    JSON.stringify({
      chapterSummaries: [
        { number: 1, summary },
        { number: 2, summary: 'Разговор в конторе.' },
      ],
    })
  );
  await expect(dialog(page).getByTestId('book-import-window').first()).toHaveAttribute(
    'data-state',
    'done'
  );
  await expect(dialog(page).getByTestId('book-import-to-review')).toBeDisabled();

  await dialog(page).getByTestId('book-import-fill-meta').click();
  await expect(dialog(page).getByTestId('book-import-manual-meta-note')).toBeVisible();

  const title = dialog(page).getByTestId('book-import-title');
  await title.fill('Моя тихая книга');
  await dialog(page).getByTestId('book-import-genre').fill('Притча');
  await dialog(page).getByTestId('book-import-synopsis').fill('Синопсис, введённый руками.');

  // Разбор не стёрт: шаг «Анализ» показывает ту же разобранную пачку, а
  // «К результату» теперь открыт без ответа чата.
  await dialog(page).getByRole('button', { name: 'Анализ' }).click();
  await expect(dialog(page).getByTestId('book-import-window').first()).toHaveAttribute(
    'data-state',
    'done'
  );
  await expect(dialog(page).getByTestId('book-import-to-review')).toBeEnabled();
  await dialog(page).getByTestId('book-import-to-review').click();
  await expect(title).toHaveValue('Моя тихая книга');

  await dialog(page).getByTestId('book-import-create').click();
  await expect(dialog(page).getByTestId('book-import-done')).toBeVisible();

  // В книгу уехали и ручные метаданные, и саммари из уже разобранной пачки.
  await expect
    .poll(async () => (await readIndexedDbValue(page, STORAGE_KEYS.booksIndex)) ?? '')
    .toContain('Моя тихая книга');
  const indexRaw = await readIndexedDbValue(page, STORAGE_KEYS.booksIndex);
  const created = (JSON.parse(indexRaw ?? '[]') as Array<{ id: string; title: string }>).find(
    entry => entry.title === 'Моя тихая книга'
  );
  expect(created).toBeTruthy();
  if (!created) return;
  registerStorageCleanup({ bookIds: [created.id] });
  await expect.poll(() => readRecordValue(page, 'books', created.id)).toContain(summary);
});

/**
 * Регистрация жанра и манеры в Библиотеке — и её отмена.
 *
 * Жанр здесь неканонический: эвристика даёт «Современная проза», а встроенный
 * жанр «Своим» не становится никогда, поэтому проверять регистрацию на нём
 * значило бы проверять пустоту. Манеру регистрирует пресет с именем
 * «Манера: <название книги>».
 *
 * Кнопка «Убрать из Библиотеки» спрашивает **факт записи**, а не память экрана:
 * поэтому после снятия и повторного включения она снова появляется, а записи
 * возвращаются. Оверлей Библиотеки тест за собой убирает: он пишется через
 * приложение, а не сидом.
 */
test('импорт регистрирует жанр и манеру в Библиотеке, и это отменяемо', async ({ page }) => {
  registerStorageCleanup({
    localKeys: [STORAGE_KEYS.library],
    dbKeys: [STORAGE_KEYS.library],
  });
  await seedBook(page, IMPORT_BOOK);
  await gotoApp(page);
  await openImport(page);
  await parseFile(page, 'Тихий роман.txt', 'text/plain', MANUSCRIPT);

  await expect(dialog(page).getByTestId('book-import-chapter-count')).toHaveText('2');
  await dialog(page).getByTestId('book-import-channel-heuristic').click();
  await dialog(page).getByTestId('book-import-to-style').click();
  await expect(dialog(page).getByTestId('book-import-style')).toBeVisible();
  await dialog(page).getByTestId('book-import-start').click();

  // Свой жанр ставим на шаге «Результат»: канонический в оверлей не попадает.
  const genre = dialog(page).getByTestId('book-import-genre');
  await genre.fill(CUSTOM_GENRE);
  await genre.press('Tab');

  await dialog(page).getByTestId('book-import-create').click();
  await expect(dialog(page).getByTestId('book-import-done')).toBeVisible();

  const card = dialog(page).getByTestId('book-import-library-card');
  await expect(card).toBeVisible();
  await expect(dialog(page).getByTestId('book-import-library-toggle')).toBeChecked();
  await expect(dialog(page).getByTestId('book-import-library-status')).toContainText(
    `Жанр «${CUSTOM_GENRE}» и пресет «Манера: Тихий роман» добавлены`
  );

  // Снятие возвращает справочник к состоянию до импорта.
  await dialog(page).getByTestId('book-import-library-remove').click();
  await expect(dialog(page).getByTestId('book-import-library-status')).toContainText(
    'ничего не добавлено'
  );
  await expect(dialog(page).getByTestId('book-import-library-remove')).toHaveCount(0);

  // Тумблер возвращает записи: отмена обратима, а не «один раз и навсегда».
  await dialog(page).getByTestId('book-import-library-toggle').click();
  await expect(dialog(page).getByTestId('book-import-library-remove')).toBeVisible();

  await expect
    .poll(async () => (await readIndexedDbValue(page, STORAGE_KEYS.booksIndex)) ?? '')
    .toContain('Тихий роман');
  const indexRaw = await readIndexedDbValue(page, STORAGE_KEYS.booksIndex);
  const created = (JSON.parse(indexRaw ?? '[]') as Array<{ id: string; title: string }>).find(
    entry => entry.title === 'Тихий роман'
  );
  if (created) registerStorageCleanup({ bookIds: [created.id] });

  await dialog(page).getByTestId('book-import-done-open').click();
  await expect(dialog(page)).toHaveCount(0);

  // Библиотека показывает ровно то, что обещала карточка: свой жанр и пресет манеры.
  await page.getByRole('navigation').getByRole('button', { name: 'Детали', exact: true }).click();
  await page.getByRole('tab', { name: 'Библиотека' }).click();
  await page.getByRole('button', { name: /^Жанры/ }).click();
  await expect(page.getByTestId(`library-genre-row-${CUSTOM_GENRE}`)).toBeVisible({
    timeout: 30_000,
  });

  await page.getByRole('button', { name: /^Манеры/ }).click();
  await expect(page.getByText('Манера: Тихий роман').first()).toBeVisible({ timeout: 30_000 });
});
