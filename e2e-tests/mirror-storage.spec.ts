import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Зеркало рукописи: копия книги в OPFS и честный статус в «Сохранности».
 *
 * Проверяем не «нажали и ладно», а результат: после правки/открытия книги в
 * `orichalc-logos/<bookId>/book.json` лежит тот же документ, статус говорит
 * «синхронизировано», а завершение прогона кладёт кольцевую копию в
 * `backups/<bookId>/`. Папка автора (`showDirectoryPicker`) в тесте не
 * выбирается: системный диалог выбора каталога Playwright не открывает, и это
 * единственная часть зеркала, которая остаётся на ручную проверку.
 */

const BOOK: BookFixture = {
  id: 'mirror-book-1',
  title: 'Зеркальная рукопись',
  genre: 'Проза',
  synopsis: 'Книга для проверки зеркала на диск.',
  pipeline: {
    id: 'mirror-pipeline',
    name: 'Только текст',
    stages: [
      {
        id: 'text',
        agentId: 'writer',
        kind: 'prose',
        label: 'Текст',
        icon: 'pen',
        enabled: true,
        mode: 'api',
      },
    ],
  },
  targetChapterCount: 3,
  chapters: [
    {
      id: 'mirror-ch-1',
      number: 1,
      title: 'Ночная смена',
      plan: 'Смотритель уходит в подвал.',
      content: 'Маяк включился сам, хотя смотритель спал.',
      summary: 'Маяк включился без смотрителя.',
    },
    { id: 'mirror-ch-2', number: 2, title: 'Пустой причал', plan: '', content: '' },
    { id: 'mirror-ch-3', number: 3, title: 'Соляная дорога', plan: '', content: '' },
  ],
};

/** Прочитать документ книги из OPFS так, как его увидит приложение. */
async function readOpfsBookBook(page: import('@playwright/test').Page): Promise<unknown> {
  return page.evaluate(async (bookId: string) => {
    const root = await navigator.storage.getDirectory();
    const mirror = await root.getDirectoryHandle('orichalc-logos');
    const dir = await mirror.getDirectoryHandle(bookId);
    const file = await dir.getFileHandle('book.json');
    const text = await (await file.getFile()).text();
    return JSON.parse(text) as unknown;
  }, BOOK.id);
}

test('зеркало пишет рукопись в OPFS и показывает это в «Сохранности»', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // «Сохранение и копии» живёт на списке книг.
  await page.getByRole('navigation').getByRole('button', { name: 'Книги', exact: true }).click();

  const status = page.getByTestId('mirror-disk-status');
  await expect(status).toBeVisible();
  // Два места названы по отдельности: копия в браузере (OPFS) и папка автора.
  await expect(status).toContainText('в браузере (OPFS)');
  await expect(status).toContainText('папка');
  // Запись идёт с задержкой после последней правки — ждём результат, а не миг.
  await expect(status).toContainText('записано в', { timeout: 20_000 });

  // В браузере без выбора папки статус обязан сказать это прямо, а не молчать.
  const pickerAvailable = await page.evaluate(
    () => typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
  );
  if (!pickerAvailable) {
    await expect(status).toContainText('папка недоступна в этом окружении');
  }

  // Подсказка «Где лежит копия» отвечает на вопрос «а где файл-то?».
  const locationToggle = page.getByTestId('copy-location-toggle');
  await expect(locationToggle).toHaveAttribute('aria-expanded', 'false');
  await locationToggle.click();
  await expect(locationToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('copy-location-detail')).toContainText('OPFS');

  // История копий — тоже часть честного статуса.
  await expect(page.getByTestId('mirror-ring-history')).toContainText('История копий');

  // Документ в OPFS — тот же конверт, что и ручная выгрузка: его можно открыть.
  const stored = (await readOpfsBookBook(page)) as { book?: { title?: string } };
  expect(stored.book?.title).toBe(BOOK.title);
});

test('конец прогона кладёт кольцевую копию и не выходит за три', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Прогон без API: единственный этап — «Текст», глава 1 уже написана.
  await page.getByRole('button', { name: 'Непрерывная генерация' }).click();
  // Глава 1 написана: начинаем с неё, чтобы прогон сразу встал на паузе и
  // завершился без единого вызова модели.
  await page.getByLabel('Начать с главы').fill('1');
  await page.getByRole('button', { name: 'Запустить', exact: true }).click();

  await expect(page.getByTestId('continuous-run-dock')).toBeVisible();
  // Останавливаем прогон: выход из сессии генерации — значимая точка зеркала.
  // Монитор — одно окно, оно открывается само на старте.
  const monitor = page.getByTestId('continuous-run-monitor');
  await expect(monitor).toBeVisible();
  await monitor.getByRole('button', { name: 'Стоп' }).click();
  // Сессию закрываем из подвала окна: иначе его оверлей перехватывает клики по шапке.
  await monitor.getByTestId('run-monitor-close').click();
  await expect(monitor).toHaveCount(0);

  await page.getByRole('navigation').getByRole('button', { name: 'Книги', exact: true }).click();
  const history = page.getByTestId('mirror-ring-history');
  // Кольцо непустое и не вышло за предел: «N из 3», где N — 1…3.
  await expect(history).toContainText(/[1-3] из 3/, { timeout: 20_000 });

  const backups = await page.evaluate(async (bookId: string) => {
    const root = await navigator.storage.getDirectory();
    const mirror = await root.getDirectoryHandle('orichalc-logos');
    const dir = await mirror.getDirectoryHandle('backups');
    const bookDir = await dir.getDirectoryHandle(bookId);
    const names: string[] = [];
    for await (const [name, handle] of bookDir.entries()) {
      if (handle.kind === 'file' && name.endsWith('.json')) names.push(name);
    }
    return names;
  }, BOOK.id);

  expect(backups.length).toBeGreaterThanOrEqual(1);
  expect(backups.length).toBeLessThanOrEqual(3);
});
