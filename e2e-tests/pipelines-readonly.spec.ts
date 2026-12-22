import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { STORAGE_KEYS } from '../src/utils/storageKeys';
import {
  gotoApp,
  readIndexedDbValue,
  registerStorageCleanup,
  seedBook,
  type BookFixture,
} from './fixtures/book';

/**
 * «Детали → Пайплайны»: встроенный пресет **читается**, копия — правится.
 *
 * Запрет живёт в двух слоях намеренно: стор (`updatePipeline` возвращает `false`)
 * страхует данные, а панель объясняет человеку, почему поле не оживает. Молчаливый
 * отказ стора читался бы как «кнопка не работает», поэтому у встроенного пресета
 * видно бейдж «встроенный», кнопку «Создать свою копию» и честный подвал.
 */

const BOOK: BookFixture = {
  id: 'pipelines-readonly-book',
  title: 'Тихий контур',
  genre: 'Проза',
  synopsis: 'Книга для проверки режима «только чтение» у встроенных пайплайнов.',
  chapters: [
    {
      id: 'pipelines-readonly-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена.',
      content: 'Первый абзац главы.',
    },
  ],
};

/** Имя встроенного пресета по умолчанию: с него панель и открывается. */
const BUILTIN_NAME = 'Полный';

async function openPipelines(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoApp(page);
  await page.getByTestId('app-tab-settings').click();
  await page.getByTestId('settings-nav-advanced').click();
  await page.getByRole('tab', { name: 'Сценарии работы' }).click();
  await expect(page.getByTestId('pipelines-builtin-badge')).toBeVisible({ timeout: 30_000 });
}

test('у встроенного пресета поля неактивны, стрелок и удаления нет', async ({ page }) => {
  await seedBook(page, BOOK);
  await openPipelines(page);

  // Причина видна до клика — в шапке открытого пресета: бейдж «встроенный» там
  // и означает «только чтение». В строке списка его нет: у пресета одно видимое
  // состояние — «по умолчанию», и Библиотека с «Деталями» печатают факт одинаково.
  await expect(page.getByTestId('pipelines-builtin-badge')).toHaveText('встроенный');
  await expect(
    page.getByRole('button').filter({ hasText: BUILTIN_NAME }).first()
  ).not.toContainText('встроенный');

  // Встроенный пресет читается, а не «сереет». Имя — текст, а не поле: серый
  // `disabled` input всё ещё обещает ввод. Полей этапа (селектов) нет вовсе —
  // значения печатаются плашками, поэтому и «Добавить этап» недоступно.
  await expect(page.getByTestId('pipelines-name-readonly')).toHaveText(BUILTIN_NAME);
  await expect(page.getByRole('textbox', { name: 'Название пайплайна' })).toHaveCount(0);
  await expect(page.getByTestId('stage-field-agent')).toHaveCount(0);
  await expect(page.getByTestId('pipelines-add-stage')).toBeDisabled();

  // Неактивная кнопка «в никуда» не обещает действие: стрелок, «Удалить» и
  // чекбокса включения у встроенного пресета нет вовсе, а не «серых».
  await expect(page.getByRole('button', { name: 'Выше' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Удалить этап' })).toHaveCount(0);
  await expect(page.getByRole('checkbox')).toHaveCount(0);

  // Подвал говорит правду вместо «изменения сохраняются автоматически».
  await expect(page.getByText(/Встроенный пресет — только чтение/)).toBeVisible();
});

/**
 * Встроенный этап — два ответа, а не пять полей с заглушками.
 *
 * Раньше карточка печатала «Агент», «Тип», «Режим», «Модель» и «Внешний чат», и
 * у API-этапа стояли плашки «только для внешнего режима», а у внешнего — «только
 * для API». Теперь «Что делает» и «Куда идёт»: второй факт называет маршрут или
 * чат, а не то, чего нет.
 */
test('карточка встроенного этапа читается двумя колонками', async ({ page }) => {
  await seedBook(page, BOOK);
  await openPipelines(page);

  const world = page.getByTestId('pipeline-stage-world');
  await expect(world.getByText('Что делает')).toBeVisible();
  await expect(world.getByText('Куда идёт')).toBeVisible();
  await expect(world).toContainText('Хранитель мира · Мир');
  await expect(world).toContainText('API · как в настройках');

  // Заглушек «только для …» в карточке больше нет ни у одного этапа.
  await expect(page.getByText('только для API')).toHaveCount(0);
  await expect(page.getByText('только для внешнего режима')).toHaveCount(0);

  for (const stage of ['critique', 'revision']) {
    await expect(page.getByTestId(`pipeline-stage-${stage}`)).toHaveAttribute('data-enabled', 'true');
  }
});

test('«Открыть в «Агентах»» ведёт на вкладку «Агенты», а не в мастерскую', async ({ page }) => {
  await seedBook(page, BOOK);
  await openPipelines(page);

  // Подпись обещает «Агенты» — туда и ведёт: раньше кнопка называлась
  // «Открыть в Мастерской», а открывала вкладку «Агенты».
  await page.getByTestId('pipeline-service-agents-open').click();
  await expect(page.getByRole('tab', { name: 'Помощники' })).toHaveAttribute(
    'aria-selected',
    'true'
  );
  await expect(page.getByTestId('agents-header')).toBeVisible();
});

test('«Создать свою копию» создаёт копию, переключает на неё и копия правится', async ({
  page,
}) => {
  // Копия живёт в сторе пайплайнов — тест, который её создал, её же и убирает.
  registerStorageCleanup({
    localKeys: [STORAGE_KEYS.pipelines],
    dbKeys: [STORAGE_KEYS.pipelines],
  });
  await seedBook(page, BOOK);
  await openPipelines(page);

  await page.getByTestId('pipelines-copy-builtin').click();

  // Копия сразу становится редактируемой: иначе действие выглядело бы как
  // «ничего не произошло» — панель осталась бы на встроенном пресете.
  await expect(
    page.locator('[data-sonner-toast]').filter({ hasText: 'Копия создана' })
  ).toBeVisible();
  await expect(page.getByTestId('pipelines-builtin-badge')).toHaveCount(0);
  await expect(page.getByText('свой пресет')).toBeVisible();

  const name = page.getByRole('textbox', { name: 'Название пайплайна' });
  await expect(name).toBeEnabled();
  await expect(name).toHaveValue(`${BUILTIN_NAME} (копия)`);
  await expect(page.getByTestId('pipelines-add-stage')).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Удалить этап' }).first()).toBeVisible();

  // Отключение проверяем на редактируемой копии: базовый пресет теперь полный.
  const disabled = page.getByTestId('pipeline-stage-critique');
  await disabled.getByRole('checkbox', { name: 'Этап «Критика» включён' }).click();
  await expect(disabled).toHaveAttribute('data-enabled', 'false');
  await expect(disabled).toHaveCSS('border-top-style', 'dashed');
  await expect(disabled).toContainText('Этап выключен — в прогоне не участвует');

  // Копия правится по-настоящему: имя уезжает в хранилище, а не в никуда.
  await name.fill('Моя копия контура');
  await expect
    .poll(() => readIndexedDbValue(page, STORAGE_KEYS.pipelines), { timeout: 10_000 })
    .toContain('Моя копия контура');

  // И переживает перезагрузку: после неё пресет виден в списке под новым именем.
  await gotoApp(page);
  await page.getByTestId('app-tab-settings').click();
  await page.getByTestId('settings-nav-advanced').click();
  await page.getByRole('tab', { name: 'Сценарии работы' }).click();
  await expect(page.getByRole('button').filter({ hasText: 'Моя копия контура' })).toBeVisible({
    timeout: 30_000,
  });
});
