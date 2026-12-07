import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { STORAGE_KEYS } from '../src/utils/storageKeys';
import { gotoApp, registerStorageCleanup, seedBook, type BookFixture } from './fixtures/book';
import { openContextSection } from './fixtures/contextPanel';
import { openRadixMenu } from './helpers/radixMenu';

/**
 * «Стилевые правила»: обобщение — только по кнопке.
 *
 * Раньше диалог вызывал модель **при открытии**: автор заглядывал в правила,
 * закрывал их, и токены уже были потрачены — без единого его решения, да ещё и
 * без индикатора (плашка API пряталась в модалах). Теперь при открытии видны
 * детерминированные кандидаты со статусом «без обобщения», а запрос уходит по
 * «Обобщить»; плашка «Генерация ИИ» при этом видна поверх модала.
 */

// Потолок времени теста — общий (e2e-tests/fixtures/app.ts → `TEST_TIMEOUT_MS`):
// личный `test.describe.configure` тут был одним из трёх на сто спеков.

const BOOK: BookFixture = {
  id: 'style-rules-book',
  title: 'Правила по кнопке',
  genre: 'Мистика',
  synopsis: 'Книга для проверки ручного обобщения стилевых правил.',
  // Служебный агент идёт в API: канал прогона книги важнее настройки агента.
  generationChannel: 'api',
  chapters: [
    {
      id: 'style-rules-ch-1',
      number: 1,
      title: 'Ночь',
      plan: 'Герой идёт в лес.',
      content: 'Тьма сгущалась над лесом, и фонарь погас.',
      styleFeedback: {
        marks: [
          {
            id: 'style-rules-mark-1',
            verdict: 'bad',
            quote: 'Тьма сгущалась над лесом',
            note: 'Штамп финала',
            createdAt: 1,
          },
        ],
        notes: [{ id: 'style-rules-note-1', text: 'Больше действия в диалогах', createdAt: 2 }],
      },
    },
  ],
};

/** Ключ API до загрузки: без него служебный агент не пойдёт в провайдера. */
async function seedApiKey(page: Page): Promise<void> {
  registerStorageCleanup({ localKeys: [STORAGE_KEYS.apiKeys] });
  await page.addInitScript(key => {
    window.localStorage.setItem(key as string, JSON.stringify({ deepseek: 'sk-e2e-test' }));
  }, STORAGE_KEYS.apiKeys);
}

test('открытие диалога не делает запросов, а «Обобщить» — делает и показывает плашку', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedApiKey(page);
  await seedBook(page, BOOK);

  // Считаем только POST к провайдеру: это и есть расход ключа.
  const providerCalls: string[] = [];
  page.on('request', request => {
    if (request.method() !== 'POST') return;
    if (/api\.deepseek\.com|api\.openai\.com|openrouter\.ai/.test(request.url())) {
      providerCalls.push(request.url());
    }
  });
  // Провайдер не отвечает: запрос висит, и плашку активности видно.
  await page.route(/api\.deepseek\.com|openrouter\.ai|api\.openai\.com/, () => {
    /* намеренно ничего */
  });

  await gotoApp(page);
  await openContextSection(page, /Замечания и правки/);
  await page.getByRole('button', { name: 'Собрать правила стиля' }).click();

  const dialog = page.getByTestId('style-rules-dialog');
  await expect(dialog).toBeVisible();
  // Детерминированные кандидаты видны сразу и помечены «без обобщения».
  await expect(dialog.getByText('без обобщения')).toBeVisible();
  await expect(dialog.getByRole('textbox').first()).toHaveValue('Больше действия в диалогах');
  expect(providerCalls, 'открытие диалога не тратит токены').toEqual([]);

  await page.getByTestId('style-rules-generalize').click();

  // Запрос ушёл, и это видно: плашка «Генерация ИИ» рендерится поверх модала
  // компактным чипом в правом нижнем углу — там же, где стоит карточка.
  await expect(page.getByTestId('api-activity-overlay')).toHaveAttribute('data-modal', 'true');
  await expect(page.getByTestId('api-activity-overlay')).toBeVisible();
  await expect.poll(() => providerCalls.length).toBeGreaterThan(0);

  // Пока идёт запрос, в стиль книги записать нельзя.
  await expect(dialog.getByRole('button', { name: /Добавить в стиль книги/ })).toBeDisabled();
});

/**
 * Пункт меню «…» → «Стиль и объём» → «Правила стиля…».
 *
 * Диалог одно время жил внутри секции «Стиль» правой панели и открывался только
 * тогда, когда эта секция уже была открыта. Теперь экземпляр диалога один — в
 * рабочей зоне (`WorkspaceDialogs`), — поэтому вход из меню работает всегда.
 */
async function openRulesFromMenu(page: Page): Promise<void> {
  const menu = await openRadixMenu(page, 'action-bar-menu');
  await menu.getByRole('menuitem', { name: 'Стиль и объём' }).hover();
  const item = page.getByTestId('action-bar-style-rules');
  await expect(item).toBeVisible();
  await item.click();
}

test('«Правила стиля…» открывает диалог, когда раздел «Стиль» закрыт', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Ни один раздел правой панели не открыт — раньше в этом состоянии входа в
  // диалог не было вовсе.
  await expect(page.getByTestId('context-section-column')).toHaveCount(0);

  await openRulesFromMenu(page);

  const dialog = page.getByTestId('style-rules-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('textbox').first()).toHaveValue('Больше действия в диалогах');
});

/**
 * Шов канала: «Обобщить» спрашивает сегмент рабочей зоны, а не только провенанс
 * книги.
 *
 * Раньше диалог шёл в API по каналу прогона книги: автор переключал
 * «Пайплайн | API | Чат» на «Чат», и обобщение всё равно тратило ключ. Теперь
 * сегмент сильнее провенанса, и при «Чате» ответ приходит из чата.
 */
test('при сегменте «Чат» «Обобщить» открывает чат-шаг, а не тратит ключ', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedApiKey(page);
  await seedBook(page, BOOK);

  const providerCalls: string[] = [];
  page.on('request', request => {
    if (request.method() !== 'POST') return;
    if (/api\.deepseek\.com|api\.openai\.com|openrouter\.ai/.test(request.url())) {
      providerCalls.push(request.url());
    }
  });

  await gotoApp(page);

  // Сегмент сессии — «Чат»: он сильнее провенанса книги (`generationChannel: 'api'`).
  await page.getByTestId('stage-channel-external').click();
  await openContextSection(page, /Замечания и правки/);
  await page.getByRole('button', { name: 'Собрать правила стиля' }).click();

  const dialog = page.getByTestId('style-rules-dialog');
  await expect(dialog).toBeVisible();
  await page.getByTestId('style-rules-generalize').click();

  // Чат-шаг с тем же промптом и разбором; запроса к провайдеру нет.
  await expect(page.getByTestId('style-rules-chat')).toBeVisible();
  expect(providerCalls, 'сегмент «Чат» не тратит ключ').toEqual([]);
});

test('на телефоне диалог тоже открывается — панель в листе не смонтирована', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await openRulesFromMenu(page);
  await expect(page.getByTestId('style-rules-dialog')).toBeVisible();
});
