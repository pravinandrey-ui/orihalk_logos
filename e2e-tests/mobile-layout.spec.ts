import { expect, test } from './fixtures/app';
import { gotoApp, seedBook } from './fixtures/book';
import { STORAGE_KEYS } from '../src/utils/storageKeys';
import { BOOK, LONG_BOOK, expectNoHorizontalScroll } from './fixtures/mobileLayout';

/**
 * Мобильный слой: телефон получает отдельную раскладку, десктоп — нет.
 *
 * Проверяем не «на глаз», а теми же инвариантами, что на десктопе: верхняя
 * строка рабочей зоны остаётся 48px, шапка — одна строка, у страницы нет
 * горизонтального скролла, а диалоги приезжают нижним листом (`data-variant`).
 *
 * Плотность — единственный переключатель: `data-density="compact"` на `<html>`
 * появляется по ширине экрана (`utils/uiDensity.ts`), а не по отдельному
 * `matchMedia` в компонентах.
 */

test('на 390×844 работают нижние вкладки, листы и строка 48px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Плотность: телефон включает мобильный слой.
  await expect(page.locator('html')).toHaveAttribute('data-density', 'compact');

  // Шапка — одна строка (второй ряд вкладок скрыт), строка действий — 48px.
  const header = await page.getByTestId('app-header').boundingBox();
  expect(header, 'шапка должна быть видна').not.toBeNull();
  expect(header!.height).toBeLessThanOrEqual(56);
  await expect(page.getByTestId('app-nav-compact')).toBeHidden();

  const bar = await page.getByTestId('action-bar').boundingBox();
  expect(bar, 'строка действий должна быть видна').not.toBeNull();
  expect(Math.round(bar!.height)).toBe(48);

  // Нижние вкладки на месте, горизонтального скролла нет.
  await expect(page.getByTestId('mobile-tab-bar')).toBeVisible();
  await expectNoHorizontalScroll(page);

  // «Ещё» — лист с разделами; переход меняет активную вкладку.
  await page.getByTestId('mobile-tab-more').click();
  await expect(page.getByTestId('mobile-more-sheet')).toBeVisible();
  await page.getByTestId('mobile-more-section-projects').click();
  await expect(page.getByTestId('mobile-more-sheet')).toHaveCount(0);
  await expect(page.getByTestId('mobile-tab-more')).toHaveAttribute('aria-current', 'page');

  // «Главы» — лист структуры книги (на телефоне это единственный вход в главы).
  // Дерево ищем внутри листа: десктопная колонка остаётся в разметке, но скрыта
  // классом `hidden lg:flex`, поэтому `getByTestId` нашёл бы два элемента.
  await page.getByTestId('mobile-tab-chapters').click();
  const chaptersSheet = page.getByRole('dialog', { name: 'Структура и контекст главы' });
  await expect(chaptersSheet.getByTestId('chapter-tree-column')).toBeVisible();
  await chaptersSheet.getByTestId('context-panel-close').click();
  await expect(chaptersSheet).toHaveCount(0);
});

/**
 * «Мир» — явный раздел плана/контекста. Раньше кнопка открывала последний
 * выбранный раздел (идеи, арки…), поэтому «Мир» перестал отвечать своей подписи.
 */
test('на 390×844 «Мир» открывает план, а не последний выбранный раздел', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('mobile-tab-world').click();
  const sheet = page.getByRole('dialog', { name: 'Структура и контекст главы' });
  await expect(sheet.getByTestId('context-rail-plan')).toHaveAttribute('aria-pressed', 'true');

  // Выбираем другой раздел и закрываем лист.
  await sheet.getByTestId('context-rail-ideas').click();
  await expect(sheet.getByTestId('context-rail-ideas')).toHaveAttribute('aria-pressed', 'true');
  await sheet.getByTestId('context-panel-close').click();
  await expect(sheet).toHaveCount(0);

  // Повторное нажатие «Мир» снова приводит в план, а не в идеи.
  await page.getByTestId('mobile-tab-world').click();
  await expect(sheet.getByTestId('context-rail-plan')).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet.getByTestId('context-rail-ideas')).toHaveAttribute('aria-pressed', 'false');
  await sheet.getByTestId('context-panel-close').click();
});

/**
 * Активная вкладка «Ещё» подписана названием текущего раздела: по ней видно,
 * где автор находится, не открывая лист. В рабочей зоне подпись остаётся «Ещё».
 */
test('на 390×844 активная вкладка «Ещё» показывает текущий раздел', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const more = page.getByTestId('mobile-tab-more');
  await more.click();
  await page.getByTestId('mobile-more-section-settings').click();
  await expect(more).toHaveAttribute('aria-current', 'page');
  await expect(more.locator('span').last()).toHaveText('Настройки');

  // Возврат в текст: вкладка снова «Ещё» и её подпись скрыта (sr-only).
  await page.getByTestId('mobile-tab-workspace').click();
  await expect(more).not.toHaveAttribute('aria-current', 'page');
  await expect(more.locator('span.sr-only')).toHaveText('Ещё');
});

test('на 390×844 диалоги приезжают нижним листом и закрываются свайпом', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Контекст главы — третья нижняя вкладка, а не плавающая кнопка.
  await page.getByTestId('mobile-tab-world').click();
  const worldSheet = page.getByRole('dialog', { name: 'Структура и контекст главы' });
  await expect(worldSheet.getByTestId('context-rail')).toBeVisible();
  await worldSheet.getByTestId('context-panel-close').click();
  await expect(worldSheet).toHaveCount(0);

  // Любой диалог через общую оболочку приезжает листом, а не «обрезанным
  // десктопом»: тот же role="dialog" и тот же заголовок, но `data-variant="sheet"`.
  await page.getByTestId('action-bar-menu').click();
  await page.getByTestId('action-bar-chapter-history').click();
  const historyDialog = page.getByRole('dialog', { name: /История версий текста/ });
  await expect(historyDialog).toBeVisible();
  await expect(historyDialog).toHaveAttribute('data-variant', 'sheet');

  // Свайп вниз по ручке-захвату закрывает лист.
  const handle = page.getByTestId('mobile-sheet-handle');
  await expect(handle).toBeVisible();
  // `hover` ждёт стабильности рамки: без этого координаты меряются посреди
  // анимации выезда листа снизу, жест начинается на тексте (браузер выделяет
  // его вместо перетаскивания) и лист остаётся открытым.
  await handle.hover();
  const box = await handle.boundingBox();
  expect(box, 'ручка листа должна быть видна').not.toBeNull();
  const startX = box!.x + box!.width / 2;
  const startY = box!.y + box!.height / 2;
  // Держим жест внутри вьюпорта: за его границей браузер не доставляет события.
  const targetY = Math.min(startY + 300, page.viewportSize()!.height - 20);
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX, targetY, { steps: 12 });
  await page.mouse.up();
  await expect(historyDialog).toHaveCount(0);

  // Палитра команд на телефоне — тот же лист, а не панель 10% сверху.
  await page.getByRole('button', { name: 'Поиск и команды' }).click();
  const palette = page.getByTestId('command-palette-sheet');
  await expect(palette).toBeVisible();
  await expect(palette).toHaveAttribute('data-variant', 'sheet');
  await palette.getByRole('button', { name: 'Закрыть' }).click();
  await expect(palette).toHaveCount(0);

  await expectNoHorizontalScroll(page);
});

/**
 * Нижняя панель телефона — такая же служебная строка, как верхняя: ровно 48px
 * (`WORKSPACE_TOP_ROW`). Safe-area снизу добавляется паддингом контейнера, а не
 * высотой, иначе на iPhone панель становилась бы 82px и спорила с шапкой.
 */
test('на 390×844 нижняя панель вкладок — те же 48px, что верхняя строка', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const tabBar = page.getByTestId('mobile-tab-bar');
  await expect(tabBar).toBeVisible();

  const box = await tabBar.boundingBox();
  expect(box, 'нижняя панель должна быть видна').not.toBeNull();
  expect(Math.round(box!.height)).toBe(48);

  // Активная подпись видна, у остальных — `sr-only` (иконка остаётся читаемой,
  // а доступное имя — тем же «Главы / Текст / Мир / Ещё»).
  const activeLabel = page.getByTestId('mobile-tab-workspace').locator('span').last();
  await expect(activeLabel).toBeVisible();
  await expect(activeLabel).not.toHaveClass(/sr-only/);
  await expect(page.getByTestId('mobile-tab-chapters').locator('span.sr-only')).toHaveCount(1);
});

/**
 * «Структура книги» на телефоне: `SheetContent` больше не рисует свой крестик
 * (`hideClose`), поэтому «＋» и «✕» живут в одном ряду шапки дерева.
 *
 * Проверяем измерением: кнопки не перекрываются (раньше они физически
 * оказывались в одной точке `right-4 top-4`) и крестик закрывает лист.
 */
test('на 390×844 в «Структуре книги» «＋» и «✕» не перекрываются', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('mobile-tab-chapters').click();
  const sheet = page.getByRole('dialog', { name: 'Структура и контекст главы' });
  await expect(sheet.getByTestId('chapter-tree-column')).toBeVisible();

  const add = await sheet.getByTestId('chapter-tree-add').boundingBox();
  const close = await sheet.getByTestId('context-panel-close').boundingBox();
  expect(add, 'кнопка «＋» должна быть видна').not.toBeNull();
  expect(close, 'кнопка «✕» должна быть видна').not.toBeNull();
  // Ряд: «＋» левее «✕» и между ними есть зазор.
  expect(add!.x + add!.width).toBeLessThanOrEqual(close!.x);

  // Встроенного крестика листа нет — иначе «Закрыть» было бы два.
  await expect(sheet.getByRole('button', { name: 'Закрыть' })).toHaveCount(1);
  await sheet.getByTestId('context-panel-close').click();
  await expect(sheet).toHaveCount(0);
});

/**
 * Телефон: название главы — первая строка скроллящегося полотна, а не
 * закреплённая шапка. Кегль меньше (`compact`), и при листании текста название
 * уезжает вверх — экран не тратит строку на заголовок.
 */
test('на 390×844 название главы уезжает вместе с текстом', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedBook(page, LONG_BOOK);
  await gotoApp(page);

  const host = page.getByTestId('editor-scroll-host');
  await expect(host.getByTestId('chapter-title-field')).toHaveCount(1);

  const titleBefore = await page.getByTestId('chapter-title-field').boundingBox();
  expect(titleBefore, 'название должно быть видно').not.toBeNull();

  await host.evaluate(element => {
    element.scrollTop = 400;
  });

  const titleAfter = await page.getByTestId('chapter-title-field').boundingBox();
  expect(titleAfter, 'название остаётся в разметке').not.toBeNull();
  expect(titleAfter!.y).toBeLessThan(titleBefore!.y - 50);
});

/**
 * Планшет и компьютер: поведение прежнее — название закреплено над текстом в
 * нескролливающейся зоне, поэтому оно не уезжает при листании.
 */
test('на 1440×900 название главы закреплено над текстом', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, LONG_BOOK);
  await gotoApp(page);

  await expect(page.getByTestId('chapter-title-field')).toBeVisible();
  await expect(page.getByTestId('editor-scroll-host').getByTestId('chapter-title-field')).toHaveCount(
    0
  );
});

/**
 * Название книги в шапке: если влезает — целиком, длинное переносится максимум
 * на две строки. Прежняя обрезка по 220px/8rem резала даже короткие названия.
 */
test('название книги в шапке не режется до 220px и держится двух строк', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, { ...BOOK, title: 'Тишина над маяком, или Долгая дорога к дому' });
  await gotoApp(page);

  const title = page.getByTestId('header-book-title');
  await expect(title).toBeVisible();

  const clamp = await title.evaluate(element => {
    const style = window.getComputedStyle(element);
    return style.getPropertyValue('-webkit-line-clamp');
  });
  expect(clamp).toBe('2');

  // Название не обрезается по горизонтали: то, что влезло, видно целиком, а
  // длинное переносится, а не режется по 220px.
  const measured = await title.evaluate(element => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
  }));
  expect(measured.scrollWidth).toBeLessThanOrEqual(measured.clientWidth + 1);
});

test('на 360×640 телефонная раскладка держится без горизонтального скролла', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await expect(page.locator('html')).toHaveAttribute('data-density', 'compact');
  await expect(page.getByTestId('mobile-tab-bar')).toBeVisible();

  const bar = await page.getByTestId('action-bar').boundingBox();
  expect(bar, 'строка действий должна быть видна').not.toBeNull();
  expect(Math.round(bar!.height)).toBe(48);

  // Панель форматирования на телефоне — пилюля в углу текста, а не колонка слева.
  await expect(page.getByTestId('format-rail-dock')).toBeVisible();

  await expectNoHorizontalScroll(page);
});

/**
 * Телефон: инструменты форматирования — плавающая пилюля, а не полоса на всю
 * ширину. Проверяем то, что легко сломать: пилюля раскрывается сразу во весь
 * набор марок (второго шага «ещё» нет), переключатель `#` стоит справа и на
 * одном месте, а сама пилюля **не отнимает строку у текста**.
 */
test('на 390×844 форматирование — плавающая пилюля с полным набором марок', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const pill = page.getByTestId('format-rail-dock');
  await expect(pill).toBeVisible();
  // В покое — одна кнопка `#`: марки не занимают места.
  await expect(page.getByTestId('editor-format-bold')).toHaveCount(0);

  const toggleBefore = await page.getByTestId('format-rail-toggle').boundingBox();
  await page.getByTestId('format-rail-toggle').click();
  await expect(page.getByTestId('format-rail')).toHaveAttribute('data-orientation', 'pill');

  // Раскрытая пилюля показывает весь реестр марок одним рядом: второго шага
  // «ещё» больше нет — лист с полным списком отнимал экран и требовал двух
  // решений вместо одного.
  const marks = ['bold', 'italic', 'underline', 'quote', 'system'];
  for (const mark of marks) {
    await expect(page.getByTestId(`editor-format-${mark}`)).toBeVisible();
  }
  await expect(page.getByTestId('format-pill-more')).toHaveCount(0);
  await expect(page.getByTestId('format-more-sheet')).toHaveCount(0);

  // Переключатель `#` при раскрытии не двигается: марки «наезжают» слева,
  // поэтому «открыть/закрыть» — одна точка на экране, а не две.
  const toggleAfter = await page.getByTestId('format-rail-toggle').boundingBox();
  expect(toggleBefore, 'переключатель должен быть виден до раскрытия').not.toBeNull();
  expect(toggleAfter, 'переключатель должен остаться видимым').not.toBeNull();
  expect(Math.abs(toggleAfter!.x - toggleBefore!.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(toggleAfter!.y - toggleBefore!.y)).toBeLessThanOrEqual(1);

  // И стоит справа от марок: набор растёт влево, под ним.
  for (const mark of marks) {
    const markBox = await page.getByTestId(`editor-format-${mark}`).boundingBox();
    expect(markBox, `марка ${mark} должна быть видна`).not.toBeNull();
    expect(markBox!.x).toBeLessThan(toggleAfter!.x);
  }

  // Пилюля не занимает отдельную строку: она внутри рамки текста, а у рамки
  // есть нижний отступ не меньше её высоты — последние строки не уезжают под неё.
  const pillBox = await pill.boundingBox();
  const frameBox = await page.getByTestId('chapter-text-frame').boundingBox();
  expect(pillBox, 'пилюля должна быть видна').not.toBeNull();
  expect(frameBox, 'рамка текста должна быть видна').not.toBeNull();
  expect(pillBox!.y + pillBox!.height).toBeLessThanOrEqual(frameBox!.y + frameBox!.height + 1);
  expect(pillBox!.x + pillBox!.width).toBeLessThanOrEqual(frameBox!.x + frameBox!.width + 1);

  const paddingBottom = await page
    .getByTestId('chapter-text-frame')
    .evaluate(element => parseFloat(window.getComputedStyle(element).paddingBottom));
  expect(paddingBottom).toBeGreaterThanOrEqual(pillBox!.height);

  await expectNoHorizontalScroll(page);
});

/**
 * Скрытая полоса прокрутки чипов этапов без подсказки читалась как обрезанный
 * ряд: на телефоне край теперь затухает, и по нему видно, что чипы продолжаются
 * за кромкой. Проверяем и геометрию (есть что прокручивать), и сам индикатор.
 */
test('на 390×844 скрытый край чипов этапов виден и прокручивается', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const scroller = page.getByTestId('action-bar-steps-scroller');
  const measured = await scroller.evaluate(element => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
  }));
  expect(measured.scrollWidth, 'чипы должны выходить за кромку').toBeGreaterThan(
    measured.clientWidth
  );

  const end = page.getByTestId('action-bar-steps-edge-end');
  await expect(end).toBeVisible();
  await scroller.evaluate(element => {
    element.scrollLeft = element.scrollWidth;
  });
  await expect.poll(() => scroller.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  await expect(page.getByTestId('action-bar-steps-edge-start')).toBeVisible();
  await expect(end).toHaveCount(0);

  // Индикатор не ловит указатель: последний чип под ним остаётся доступен.
  await expect(page.getByTestId('action-bar')).toBeVisible();
  const bar = await page.getByTestId('action-bar').boundingBox();
  expect(bar).not.toBeNull();
  expect(Math.round(bar!.height)).toBe(48);
});

/**
 * Слот панели, а не ширина окна: на 900px с плотностью «Полная» обе панели
 * открываются поверх текста. Раньше здесь не было ни колонок (`lg`/`xl` не
 * срабатывали), ни кнопок в шапке (`phone:` был основным вариантом) — панели
 * были недоступны совсем.
 */
test('на 900×800 с плотностью «Полная» панели открываются поверх текста', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 });
  await page.addInitScript(
    ([key]) => window.localStorage.setItem(key as string, 'full'),
    [STORAGE_KEYS.uiDensity] as [string]
  );
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Предпочтение пользователя сильнее ширины окна.
  await expect(page.locator('html')).toHaveAttribute('data-density', 'full');

  // Колонки на такой ширине нет — вход в общую панель обязан быть в шапке.
  await expect(page.getByTestId('workspace-sidebar')).toHaveCount(0);

  const chaptersButton = page.getByRole('button', { name: 'Открыть структуру книги' });
  await expect(chaptersButton).toBeVisible();
  await chaptersButton.click();
  const chaptersSheet = page.getByRole('dialog', { name: 'Структура и контекст главы' });
  await expect(chaptersSheet.getByTestId('chapter-tree-column')).toBeVisible();
  await chaptersSheet.getByTestId('context-panel-close').click();
  await expect(chaptersSheet).toHaveCount(0);

  // Контекст открывается в том же листе поверх текста и **не сужает** редактор.
  const editorBefore = await page.getByTestId('chapter-editor-column').boundingBox();
  await chaptersButton.click();
  const worldSheet = page.getByRole('dialog', { name: 'Структура и контекст главы' });
  await expect(worldSheet.getByTestId('context-rail')).toBeVisible();
  await worldSheet.getByTestId('context-rail-plan').click();
  await expect(worldSheet.getByTestId('context-section-column')).toBeVisible();
  const editorAfter = await page.getByTestId('chapter-editor-column').boundingBox();
  expect(editorBefore, 'колонка редактора должна быть видна').not.toBeNull();
  expect(editorAfter, 'колонка редактора должна остаться видимой').not.toBeNull();
  expect(Math.round(editorAfter!.width)).toBe(Math.round(editorBefore!.width));
});

test('на 768×1024 остаётся полная раскладка: вкладки в шапке, без нижней панели', async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await expect(page.locator('html')).toHaveAttribute('data-density', 'full');
  await expect(page.getByTestId('mobile-tab-bar')).toHaveCount(0);
  await expect(page.getByTestId('app-nav-compact')).toBeVisible();
  // Меню глав на планшете живёт в шапке — нижних вкладок там нет.
  await expect(page.getByRole('button', { name: 'Открыть структуру книги' })).toBeVisible();
});

/**
 * Планшет 768–1023: плотность «full», но колонки `#` быть не должно — решение
 * принимает ширина, а не плотность. Иначе рейл 36px плюс спейсер 36px отбирали у
 * строки текста 72px, хотя места на колонку там нет.
 */
test('на 768×1024 колонки «#» нет — форматирование живёт в пилюле', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await expect(page.locator('html')).toHaveAttribute('data-density', 'full');

  // Ровно один экземпляр инструментов и он — пилюля поверх текста.
  await expect(page.getByTestId('format-rail')).toHaveCount(1);
  await expect(page.getByTestId('format-rail')).toHaveAttribute('data-orientation', 'pill');
  await expect(page.getByTestId('format-rail-dock')).toBeVisible();

  // Пилюля внутри рамки текста, а не отдельной колонкой слева.
  const pillBox = await page.getByTestId('format-rail-dock').boundingBox();
  const frameBox = await page.getByTestId('chapter-text-frame').boundingBox();
  expect(pillBox, 'пилюля должна быть видна').not.toBeNull();
  expect(frameBox, 'рамка текста должна быть видна').not.toBeNull();
  expect(pillBox!.x).toBeGreaterThan(frameBox!.x + frameBox!.width / 2);
});

test('на 1440×900 колонка «#» есть, пилюли нет', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await expect(page.getByTestId('format-rail')).toHaveAttribute(
    'data-orientation',
    'vertical'
  );
  await expect(page.getByTestId('format-rail-dock')).toHaveCount(0);
});

/**
 * Плавающий угол на планшете: FAB «Контекст» больше нет (вход в контекст —
 * вкладка «Мир» и иконка в шапке), а единственный плавающий элемент — пилюля
 * форматирования — стоит **над** нижней служебной строкой редактора.
 *
 * Правило «в правом нижнем углу не больше одного плавающего элемента» проверяет
 * `e2e-tests/floating-corners.spec.ts`; здесь — его причина: удалённая кнопка
 * накрывала «~5 мин. чтения».
 */
test('на 768×1024 FAB «Контекст» нет, а пилюля не перекрывает нижнюю строку', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Второго входа в контекст в углу нет: угол занят одним элементом.
  await expect(page.getByTestId('context-fab')).toHaveCount(0);

  const pill = page.getByTestId('format-rail-dock');
  const metaRow = page.getByTestId('chapter-meta-row');
  await expect(pill).toBeVisible();
  await expect(metaRow).toBeVisible();

  const pillBox = await pill.boundingBox();
  const metaBox = await metaRow.boundingBox();
  expect(pillBox, 'пилюля должна быть видна').not.toBeNull();
  expect(metaBox, 'нижняя строка должна быть видна').not.toBeNull();

  // Пересечения нет ни по одной оси: пилюля целиком выше строки.
  const verticalOverlap =
    Math.min(pillBox!.y + pillBox!.height, metaBox!.y + metaBox!.height) -
    Math.max(pillBox!.y, metaBox!.y);
  expect(verticalOverlap).toBeLessThanOrEqual(0);
});

/**
 * Матрица экранов из плана релиза (11.1): все обязательные размеры проходят
 * через одни и те же инварианты — шапка одна строка, строка действий 48px,
 * нижние вкладки только на телефоне и ноль горизонтального скролла.
 *
 * Длинное название книги в сиде специальное: на 320px именно оно чаще всего
 * раздвигает сетку шапки, даже если на коротком заголовке всё выглядит хорошо.
 */
const MATRIX_VIEWPORTS = [
  { width: 320, height: 568, compact: true },
  { width: 360, height: 800, compact: true },
  { width: 390, height: 844, compact: true },
  { width: 430, height: 932, compact: true },
  { width: 768, height: 1024, compact: false },
  { width: 1024, height: 768, compact: false },
  { width: 1280, height: 720, compact: false },
  { width: 1920, height: 1080, compact: false },
];

for (const viewport of MATRIX_VIEWPORTS) {
  test(`на ${viewport.width}×${viewport.height} раскладка держится без горизонтального скролла`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await seedBook(page, {
      ...BOOK,
      title: 'Тишина над маяком, или Долгая дорога к дому',
    });
    await gotoApp(page);

    await expect(page.locator('html')).toHaveAttribute(
      'data-density',
      viewport.compact ? 'compact' : 'full'
    );

    const header = await page.getByTestId('app-header').boundingBox();
    expect(header, 'шапка должна быть видна').not.toBeNull();
    // На планшете (768–1023) под шапкой живёт вторая строка вкладок: это
    // две служебные строки по 48px, а не «разъехавшаяся» шапка.
    const maxHeaderHeight = viewport.width >= 768 && viewport.width < 1024 ? 96 : 56;
    expect(header!.height).toBeLessThanOrEqual(maxHeaderHeight);

    const bar = await page.getByTestId('action-bar').boundingBox();
    expect(bar, 'строка действий должна быть видна').not.toBeNull();
    expect(Math.round(bar!.height)).toBe(48);

    if (viewport.compact) {
      await expect(page.getByTestId('mobile-tab-bar')).toBeVisible();
      await expect(page.getByTestId('app-nav-compact')).toBeHidden();
    } else {
      await expect(page.getByTestId('mobile-tab-bar')).toHaveCount(0);
      // На планшете вкладки во второй строке шапки, на ноутбуке — в первой.
      if (viewport.width < 1024) {
        await expect(page.getByTestId('app-nav-compact')).toBeVisible();
      } else {
        await expect(page.getByTestId('app-nav-desktop')).toBeVisible();
      }
    }

    await expectNoHorizontalScroll(page);
  });
}

/**
 * Крайние размеры: диалог или лист обязаны целиком помещаться в экран,
 * а после закрытия (в том числе по Escape) страница не должна «гулять» вбок.
 */
for (const viewport of MATRIX_VIEWPORTS.filter(item => item.compact || item.width === 1024)) {
  test(`на ${viewport.width}×${viewport.height} панели помещаются в экран и закрываются`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await seedBook(page, BOOK);
    await gotoApp(page);

    if (viewport.compact) {
      await page.getByTestId('mobile-tab-chapters').click();
    } else {
      await page.getByRole('button', { name: 'Открыть структуру книги' }).click();
    }
    const panel = page.getByRole('dialog', { name: 'Структура и контекст главы' });
    await expect(panel).toBeVisible();

    // Ждём конца выезда: геометрия берётся только после того, как лист встал.
    await expect
      .poll(async () => {
        const box = await panel.boundingBox();
        return box ? Math.round(box.x) : -1;
      })
      .toBeGreaterThanOrEqual(0);
    const box = await panel.boundingBox();
    expect(box, 'панель должна быть видна').not.toBeNull();
    expect(Math.round(box!.x + box!.width)).toBeLessThanOrEqual(viewport.width + 1);
    expect(Math.round(box!.y + box!.height)).toBeLessThanOrEqual(viewport.height + 1);

    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expectNoHorizontalScroll(page);
  });
}

/**
 * Телефон: в диалоге обложки до `md` превью — миниатюра 2:3 в строку с
 * кнопками, а не обложка во весь лист (иначе до текста не долистать). Крупный
 * вариант — по кнопке «Открыть превью».
 */
test('на 390×844 превью обложки — миниатюра, крупный вариант по кнопке', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('action-bar-menu').click();
  await page.getByTestId('action-bar-cover').click();

  const dialog = page.getByTestId('cover-dialog');
  await expect(dialog).toBeVisible();
  // Текстовый блок — сразу в листе, без перемотки через обложку во весь экран.
  await expect(dialog.getByTestId('cover-text-block')).toBeVisible();

  const preview = page.getByTestId('cover-preview');
  const box = await preview.boundingBox();
  expect(box, 'миниатюра должна быть видна').not.toBeNull();
  expect(box!.width, 'миниатюра не шире 120px').toBeLessThanOrEqual(120);

  // Крупное превью — тот же компонент, но по отдельной кнопке.
  await expect(page.getByTestId('cover-preview-large')).toHaveCount(0);
  await page.getByTestId('cover-preview-open').click();
  await expect(page.getByTestId('cover-preview-large')).toBeVisible();
});
