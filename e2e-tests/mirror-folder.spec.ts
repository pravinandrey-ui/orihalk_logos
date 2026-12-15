import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { STORAGE_KEYS } from '../src/utils/storageKeys';

/**
 * Выбор папки на диске: причина названа, а не подразумевается.
 *
 * `showDirectoryPicker` есть только в Chromium, поэтому в браузере без него
 * кнопки «Выбрать папку…» нет вовсе. Молчаливое отсутствие кнопки читается как
 * «сломалось», и раньше на этом месте карточка копии пространства ещё и врала
 * про браузер. Теперь:
 *
 *  - строка «Сохранение рукописи» говорит «папка недоступна в этом окружении» и
 *    называет ручной путь вместо записи в папку;
 *  - карточка «Копия всего пространства» выключает тумблер: включать то, что
 *    ничего не делает, нельзя, — и объясняет причину подписью;
 *  - причина — факт окружения, поэтому она переживает перезагрузку.
 *
 * Вторая половина спека — про ложные следы выбора папки:
 *
 *  - **жест.** Подменённый пикер записывает `navigator.userActivation.isActive`
 *    в момент вызова. Диалог обязан вызываться первым действием обработчика:
 *    любой `await` до него съедает активацию, и браузер молча не показывает
 *    диалог. Тест держит это правило, а не порядок строк в файле;
 *  - **один диалог за раз.** Второй вызов отменил бы первый, и выбранная папка
 *    потерялась бы вместе с отменой. Пока идёт выбор, кнопка выключена;
 *  - **«закрыл» ≠ «не показан».** `AbortError` при живом фокусе — молчание;
 *    тот же `AbortError` в нефокусированном документе — причина инлайном и
 *    запись в журнале. Отмена автором в журнал не едет: это не сбой.
 *
 * API убирается до загрузки приложения: `showDirectoryPicker` живёт на прототипе
 * окна, поэтому `delete` вернул бы его обратно.
 */

const BOOK: BookFixture = {
  id: 'mirror-folder-book-1',
  title: 'Без папки',
  genre: 'Проза',
  synopsis: 'Книга для проверки окружения без выбора папки.',
  chapters: [
    { id: 'mf-ch-1', number: 1, title: 'Глава первая', plan: '', content: 'Начало.' },
  ],
};

async function removeFolderPicker(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: undefined,
      configurable: true,
      writable: true,
    });
  });
}

/**
 * Диалог папки есть, но браузер его не показывает и отвечает отказом.
 *
 * Так ведут себя встроенное окно и нефокусированная вкладка: API на месте, а
 * выбора не происходит. Раньше это был молчаливый `return` — «нажал и ничего».
 */
async function rejectFolderPicker(page: Page, errorName = 'SecurityError'): Promise<void> {
  await page.addInitScript(name => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: () =>
        Promise.reject(Object.assign(new Error('диалог не показан'), { name: name as string })),
      configurable: true,
      writable: true,
    });
  }, errorName);
}

/** Что записал подменённый пикер: сколько вызовов и был ли жест активен. */
interface PickerProbe {
  calls: number;
  active: boolean | null;
}

/** Настоящий OPFS-каталог вместо системного диалога: handle живой и клонируемый. */
async function opfsFolder(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const target = (window as unknown as { __pickerResolve?: (handle: unknown) => void })
      .__pickerResolve;
    const handle = await root.getDirectoryHandle('Тестовая папка', { create: true });
    target?.(handle);
  });
}

function readProbe(page: Page): Promise<PickerProbe> {
  return page.evaluate(() => {
    const state = (window as unknown as { __picker?: PickerProbe }).__picker;
    return state ?? { calls: 0, active: null };
  });
}

/**
 * Пикер, который сразу отдаёт OPFS-каталог, но сначала записывает, был ли
 * активен жест. Проверяет инвариант «диалог — первым действием обработчика».
 */
async function gestureProbePicker(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const state: PickerProbe = { calls: 0, active: null };
    (window as unknown as { __picker: PickerProbe }).__picker = state;
    Object.defineProperty(window, 'showDirectoryPicker', {
      configurable: true,
      writable: true,
      value: async () => {
        state.calls += 1;
        // Момент вызова — единственное место, где видно, не съел ли жест `await`.
        state.active = Boolean(navigator.userActivation?.isActive);
        const root = await navigator.storage.getDirectory();
        return root.getDirectoryHandle('Тестовая папка', { create: true });
      },
    });
  });
}

/** Пикер, который не отвечает, пока тест не разрешит выбор: диалог «открыт». */
async function deferredPicker(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const state: PickerProbe = { calls: 0, active: null };
    (window as unknown as { __picker: PickerProbe }).__picker = state;
    Object.defineProperty(window, 'showDirectoryPicker', {
      configurable: true,
      writable: true,
      value: () =>
        new Promise(resolve => {
          state.calls += 1;
          (window as unknown as { __pickerResolve?: (handle: unknown) => void }).__pickerResolve =
            resolve;
        }),
    });
  });
}

/** Скверы журнала ошибок: по ним видно, что именно попало в журнал. */
async function errorLogScopes(page: Page): Promise<string[]> {
  return page.evaluate(key => {
    const raw = window.sessionStorage.getItem(key as string);
    if (!raw) return [];
    try {
      return (JSON.parse(raw) as Array<{ scope?: string }>).map(entry => entry.scope ?? '');
    } catch {
      return [];
    }
  }, STORAGE_KEYS.errorLog as string);
}

/** «Сохранение и копии» живёт на списке книг: вход один. */
async function openBooks(page: Page): Promise<void> {
  await page.getByRole('navigation').getByRole('button', { name: 'Книги', exact: true }).click();
  // Раздел «Книги» — ленивый чанк: первый вход в холодном прогоне платит за его
  // сборку, поэтому ждём строку состояния, а не один кадр после клика.
  await expect(page.getByTestId('mirror-disk-status')).toBeVisible({ timeout: 30_000 });
}

test('без выбора папки причина названа и переживает перезагрузку', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await removeFolderPicker(page);
  await seedBook(page, BOOK);
  await gotoApp(page);

  await openBooks(page);

  const status = page.getByTestId('mirror-disk-status');
  await expect(status).toContainText('папка недоступна в этом окружении');
  await expect(status).toContainText('выгрузите бэкап вручную');
  // Кнопки выбора нет: её место занимает причина, а не пустая полка без действий.
  await expect(page.getByTestId('mirror-choose-folder')).toHaveCount(0);

  // Причина — факт окружения, а не случайность первого рендера.
  await page.reload();
  await expect(page.getByTestId('boot-splash')).toHaveCount(0, { timeout: 60_000 });
  await page.getByRole('navigation').getByRole('button', { name: 'Книги', exact: true }).click();
  await expect(page.getByTestId('mirror-disk-status')).toContainText(
    'папка недоступна в этом окружении'
  );
  await expect(page.getByTestId('mirror-choose-folder')).toHaveCount(0);

  // Карточка копии пространства: тумблер выключен, причина — в подписи.
  await page.getByRole('navigation').getByRole('button', { name: 'Настройки', exact: true }).click();
  await page
    .getByRole('navigation', { name: 'Разделы настроек' })
    .getByRole('button', { name: 'Сохранение и копии' })
    .click();

  const card = page.getByTestId('workspace-copy-card');
  await expect(card).toBeVisible();
  await expect(page.getByTestId('workspace-copy-toggle')).toBeDisabled();
  await expect(page.getByTestId('workspace-copy-status')).toContainText(
    'Полный бэкап можно выгрузить вручную'
  );
});

test('отказ диалога папки называет причину инлайном, а не молчит', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await rejectFolderPicker(page);
  await seedBook(page, BOOK);
  await gotoApp(page);

  await openBooks(page);

  // API есть — значит, кнопка есть: отказ приходит по нажатию, а не вместо неё.
  const choose = page.getByTestId('mirror-choose-folder');
  await expect(choose).toBeVisible({ timeout: 30_000 });
  await choose.click();

  const error = page.getByTestId('mirror-folder-error');
  await expect(error).toBeVisible();
  await expect(error).toContainText('откройте приложение по https или в отдельном окне');
  // Ответ на жест остаётся на месте жеста: кнопку не убираем.
  await expect(choose).toBeVisible();

  // Факты окружения — ответ на «почему папка не выбирается?», без консоли.
  await page.getByTestId('copy-location-toggle').click();
  const env = page.getByTestId('mirror-env');
  await expect(env).toBeVisible();
  await expect(env).toContainText('окружение:');
  await expect(env).toContainText('выбор папки: есть');
  await expect(env).toContainText('отдельное окно');
  await expect(env).toContainText('адрес защищён');
});

test('диалог вызывается с активным жестом, и выбранная папка появляется в строке', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await gestureProbePicker(page);
  await seedBook(page, BOOK);
  await gotoApp(page);

  await openBooks(page);

  const choose = page.getByTestId('mirror-choose-folder');
  await expect(choose).toBeVisible({ timeout: 30_000 });
  await choose.click();

  // Страж «диалог — первым действием»: подготовка перед вызовом съела бы жест,
  // и браузер молча не показал бы диалог.
  await expect.poll(() => readProbe(page)).toMatchObject({ calls: 1, active: true });

  // Ветка успеха доходит до конца: папка названа, плашки нет.
  await expect(page.getByTestId('mirror-disk-status')).toContainText('папка «Тестовая папка');
  await expect(page.getByTestId('mirror-folder-error')).toHaveCount(0);
  // Успех — не сбой: в журнале выбора папки не появляется ничего.
  expect(await errorLogScopes(page)).not.toContain('storage:mirror-pick');
});

const MIRROR_FILE = `Без папки (${BOOK.id}).json`;

/** Перезаписать файл books «извне» — как правка на другой машине. */
async function writeExternalNewerCopy(page: Page): Promise<string> {
  return page.evaluate(
    async ([name, bookId]) => {
      const root = await navigator.storage.getDirectory();
      const picked = await root.getDirectoryHandle('Тестовая папка');
      const folder = await picked.getDirectoryHandle('Орихалк Логос', { create: true });
      const handle = await folder.getFileHandle(name as string, { create: true });
      const content = JSON.stringify({
        format: 'orichalc-logos-book',
        version: 1,
        exportedAt: Date.now() + 1_000_000,
        book: { id: bookId, title: 'Версия с другой машины', updatedAt: Date.now() + 1_000_000 },
      });
      const writable = await handle.createWritable();
      await writable.write(content);
      await writable.close();
      return content;
    },
    [MIRROR_FILE, BOOK.id] as [string, string]
  );
}

async function readFolderCopy(page: Page): Promise<string | null> {
  return page.evaluate(async name => {
    try {
      const root = await navigator.storage.getDirectory();
      const picked = await root.getDirectoryHandle('Тестовая папка', { create: false });
      const folder = await picked.getDirectoryHandle('Орихалк Логос', { create: false });
      const handle = await folder.getFileHandle(name as string, { create: false });
      return (await (await handle.getFile()).text()) as string;
    } catch {
      // Файла ещё нет (первая запись зёркала могла не завершиться) — poll ждёт.
      return null;
    }
  }, MIRROR_FILE);
}

test('более новая версия в папке не затирается, а названа конфликтом', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await gestureProbePicker(page);
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openBooks(page);

  const choose = page.getByTestId('mirror-choose-folder');
  await expect(choose).toBeVisible({ timeout: 30_000 });
  await choose.click();
  await expect(page.getByTestId('mirror-disk-status')).toContainText('папка «Тестовая папка');

  // Дожидаемся первой записи: только после неё в папке есть файл, который можно
  // «исправить вне приложения».
  await expect.poll(() => readFolderCopy(page), { timeout: 20_000 }).not.toBeNull();
  const external = await writeExternalNewerCopy(page);

  // Повторный выбор — тот же жест, но теперь он вызывает немедленную запись
  // зеркала. Более новая версия в папке обязана остановить перезапись.
  await page.getByTestId('mirror-change-folder').click();
  const status = page.getByTestId('mirror-disk-status');
  await expect(status).toContainText('найдена более новая версия', { timeout: 20_000 });
  await expect(status).toContainText('не перезаписан');
  expect(await readFolderCopy(page)).toBe(external);

  // Локальная рукопись при конфликте не исчезает: копия в браузере продолжает
  // работать, а автор видит понятный следующий шаг.
  await expect(status).toContainText('в браузере (OPFS)');
});

test('второй клик во время выбора не открывает второй диалог', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await deferredPicker(page);
  await seedBook(page, BOOK);
  await gotoApp(page);

  await openBooks(page);

  const choose = page.getByTestId('mirror-choose-folder');
  await expect(choose).toBeVisible({ timeout: 30_000 });
  await choose.click();

  // Пока диалог открыт, кнопка выключена и говорит об этом `aria-busy`.
  await expect(choose).toBeDisabled();
  await expect(choose).toHaveAttribute('aria-busy', 'true');

  // Второй клик физически не проходит: до пикера он не доезжает.
  await choose.dispatchEvent('click');
  expect((await readProbe(page)).calls).toBe(1);

  // Первый диалог всё-таки завершается — папка выбрана и запомнена.
  await opfsFolder(page);
  await expect(page.getByTestId('mirror-disk-status')).toContainText('папка «Тестовая папка');
  expect((await readProbe(page)).calls).toBe(1);
});

test('отмена выбора папки — молчание, без плашки и записи в журнале', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await rejectFolderPicker(page, 'AbortError');
  await seedBook(page, BOOK);
  await gotoApp(page);

  await openBooks(page);

  // Автор закрыл диалог: документ в фокусе и вкладка видима — именно это
  // отличает «закрыл» от «браузер не показал». Фокус задаётся явно, чтобы тест
  // не зависел от того, как headless-браузер отвечает на `hasFocus()`.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => true });
  });

  const choose = page.getByTestId('mirror-choose-folder');
  await expect(choose).toBeVisible({ timeout: 30_000 });
  await choose.click();

  // «Закрыл» — не сбой: плашки нет, кнопка снова в строю.
  await expect(choose).toBeEnabled();
  await expect(page.getByTestId('mirror-folder-error')).toHaveCount(0);
  expect(await errorLogScopes(page)).not.toContain('storage:mirror-pick');
});

test('если браузер не показал диалог, причина названа, а факт попал в журнал', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await rejectFolderPicker(page, 'AbortError');
  await seedBook(page, BOOK);
  await gotoApp(page);

  await openBooks(page);

  // Нефокусированный документ — ровно тот случай, в котором браузер отдаёт
  // `AbortError`, не показав диалог (сюда же скрытая вкладка и DevTools).
  await page.evaluate(() => {
    Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => false });
  });

  const choose = page.getByTestId('mirror-choose-folder');
  await expect(choose).toBeVisible({ timeout: 30_000 });
  await choose.click();

  const error = page.getByTestId('mirror-folder-error');
  await expect(error).toBeVisible();
  await expect(error).toContainText('не показал диалог выбора папки');
  await expect(error).toContainText('вернитесь в окно приложения и повторите');

  // Молчание здесь и было главной ложью: диалог не показан — это отказ,
  // и он остаётся в журнале с фактами окружения.
  await expect.poll(() => errorLogScopes(page)).toContain('storage:mirror-pick');
});
