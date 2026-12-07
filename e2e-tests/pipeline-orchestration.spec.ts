import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { enableExpertMode } from './fixtures/ui-mode';
import { openRadixMenu } from './helpers/radixMenu';
import type { Pipeline } from '../src/types/pipeline';

/**
 * Оркестрация пайплайна: порядок этапов, предупреждение о «Редактуре» раньше
 * «Ревизии», пропуск ревизии по решению автора, параллельный анализ и канал
 * «Мира».
 *
 * Всё, что здесь проверяется, — видимое поведение без единого вызова модели:
 * порядок этапов читается по номерам карточек, замечание — в панели
 * «Здоровье пайплайна», галочка пропуска живёт в диалоге прогона, а «Мир» при
 * внешнем канале открывает диалог этапа, а не тратит ключ.
 */

const PROSE_STAGE = {
  id: 'text',
  agentId: 'writer',
  kind: 'prose' as const,
  label: 'Текст',
  icon: 'pen' as const,
  enabled: true,
  mode: 'api' as const,
};

const PLAN_STAGE = {
  id: 'plan',
  agentId: 'outliner',
  kind: 'plan' as const,
  label: 'План',
  icon: 'plan' as const,
  enabled: true,
  mode: 'api' as const,
};

const REVISION_STAGE = {
  id: 'revision',
  agentId: 'reviser',
  kind: 'revision' as const,
  label: 'Ревизия',
  icon: 'wand' as const,
  enabled: true,
  mode: 'api' as const,
};

/** Открыть «Детали» → «Пайплайны»: единственный вход в пресеты и здоровье. */
async function openPipelinesTab(page: Page): Promise<void> {
  await page.getByRole('navigation').getByRole('button', { name: 'Детали', exact: true }).click();
  await page.getByRole('tab', { name: 'Пайплайны' }).click();
  await expect(page.getByRole('tab', { name: 'Пайплайны' })).toHaveAttribute('aria-selected', 'true');
}

/** POST к провайдеру/прокси — это и есть расход ключа. */
function collectApiCalls(page: Page): string[] {
  const calls: string[] = [];
  page.on('request', request => {
    if (request.method() !== 'POST') return;
    const url = request.url();
    if (/api\.deepseek\.com|api\.openai\.com|openrouter\.ai|\/api\/proxy|\/api\/chat/i.test(url)) {
      calls.push(url);
    }
  });
  return calls;
}

test('премиум-пресет ставит «Редактуру» после «Ревизии», а «Мир» — последним', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, {
    id: 'orchestration-preset-book',
    title: 'Порядок этапов',
    genre: 'Проза',
    synopsis: 'Книга для проверки порядка этапов встроенного пресета.',
    chapters: [{ id: 'orchestration-ch-1', number: 1, title: 'Пролог', content: 'Текст.' }],
  });
  await enableExpertMode(page);
  await gotoApp(page);
  await openPipelinesTab(page);

  await page.getByTestId('pipeline-preset-premium').click();

  // Порядок читается самими карточками: этап — шаг последовательности, а не
  // строка «Порядок: …» в подвале. Подвал повторял карточки и устаревал молча,
  // поэтому здесь сравнивается место этапа в цепочке.
  const labels = await page
    .getByRole('group', { name: /^Этап \d+ из \d+: / })
    .evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label') ?? ''));
  const positionOf = (label: string) => labels.findIndex(item => item.endsWith(`: ${label}`));

  expect(positionOf('Непрерывность')).toBeGreaterThan(-1);
  // Чистовая полировка — последняя правка текста: «Ревизия» → «Редактура», а
  // «Мир» замыкает цепочку.
  expect(positionOf('Ревизия')).toBeLessThan(positionOf('Редактура'));
  expect(positionOf('Редактура')).toBeLessThan(positionOf('Мир'));
  expect(positionOf('Мир')).toBe(labels.length - 1);
});

const OLD_ORDER_PIPELINE: Pipeline = {
  id: 'orchestration-editor-first',
  name: 'Редактура раньше ревизии',
  stages: [
    PLAN_STAGE,
    PROSE_STAGE,
    {
      id: 'editor',
      agentId: 'editor',
      kind: 'revision',
      label: 'Редактура',
      icon: 'wand',
      enabled: true,
      mode: 'api',
    },
    REVISION_STAGE,
    {
      id: 'world',
      agentId: 'entityExtractor',
      kind: 'world',
      label: 'Мир',
      icon: 'globe',
      enabled: true,
      mode: 'api',
    },
  ],
};

const BOOK: BookFixture = {
  id: 'orchestration-book',
  title: 'Тихий контур',
  genre: 'Мистика',
  synopsis: 'Смотритель перестал зажигать маяк.',
  pipeline: OLD_ORDER_PIPELINE,
  chapters: [
    {
      id: 'orchestration-ch-1',
      number: 1,
      title: 'Ночная смена',
      plan: 'Смотритель уходит в подвал.',
      content: 'Маяк включился сам, хотя смотритель спал.',
    },
  ],
};

test('панель здоровья предупреждает, что редактура стоит раньше ревизии', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await enableExpertMode(page);
  await gotoApp(page);
  await openPipelinesTab(page);

  const health = page.getByTestId('pipeline-health');
  await expect(health).toBeVisible();
  // Один раскрыватель на все замечания — без второго, «про качество промптов».
  await health.getByRole('button', { name: 'Показать' }).click();
  await expect(health).toContainText('Редактура стоит раньше ревизии');
  await expect(health).not.toContainText('«Мир» идёт раньше этапа');
});

test('пропуск ревизии — галочка автора: выключена по умолчанию и запоминается', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const openDialog = async () => {
    await page.getByRole('button', { name: 'Непрерывная генерация' }).click();
  };

  await openDialog();
  const option = page.getByTestId('generation-skip-revision');
  await expect(option).toBeVisible();
  const checkbox = option.getByRole('checkbox');
  // По умолчанию выключено: без решения автора ревизия выполняется всегда.
  await expect(checkbox).not.toBeChecked();

  await checkbox.click();
  await expect(checkbox).toBeChecked();

  // Привычка устройства: диалог закрыт и открыт заново, выбор на месте.
  await page.getByRole('button', { name: 'Отмена' }).click();
  await expect(page.getByRole('button', { name: 'Непрерывная генерация' })).toBeVisible();
  await openDialog();
  await expect(page.getByTestId('generation-skip-revision').getByRole('checkbox')).toBeChecked();
});

test('параллельный анализ — настройка экономии токенов, по умолчанию выключена', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByRole('navigation').getByRole('button', { name: 'Настройки', exact: true }).click();
  // «Ключи и модели» живут в «Подключении»: раздел выбирается явно.
  await page
    .getByRole('navigation', { name: 'Разделы настроек' })
    .getByRole('button', { name: 'Подключение' })
    .click();
  await page.getByTestId('settings-open-api').click();

  // Значения экономии по умолчанию — свёрнутая секция: сначала раскрываем её шапкой.
  const saving = page.getByTestId('api-settings-token-saving');
  await expect(saving).toBeVisible();
  await saving.getByRole('button', { name: /Значения по умолчанию/ }).click();

  const toggle = saving.getByTestId('api-settings-parallel-analysis');
  await expect(toggle).toBeVisible();
  // По умолчанию выключено: параллелизм — решение автора, а не дефолт.
  await expect(toggle).not.toBeChecked();
  // Честность обещания: у режима нет живого стрима.
  await expect(saving).toContainText('Живого стрима в этом режиме нет');

  await toggle.click();
  await expect(toggle).toBeChecked();
});

const WORLD_CHAT_PIPELINE: Pipeline = {
  id: 'orchestration-world-chat',
  name: 'Мир в чате',
  stages: [
    PLAN_STAGE,
    PROSE_STAGE,
    {
      id: 'world',
      agentId: 'entityExtractor',
      kind: 'world',
      label: 'Мир',
      icon: 'globe',
      enabled: true,
      mode: 'external',
      externalChatId: 'kimi',
    },
  ],
};

test('хранитель мира при внешнем канале открывает диалог этапа и не тратит API', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, { ...BOOK, pipeline: WORLD_CHAT_PIPELINE });
  const apiCalls = collectApiCalls(page);
  await gotoApp(page);

  const menu = await openRadixMenu(page, 'action-bar-menu');
  await menu.getByRole('menuitem', { name: 'Проверки и правка' }).hover();
  const item = page.getByRole('menuitem', { name: /Обновить Библию мира/ });
  await expect(item).toBeVisible();
  await item.click();

  // **Меню выбирает этап, но не запускает его.** Инвариант «один запуск этапа»:
  // пункт подменю делает этап текущим (`onSelectStage`), а запускает главный
  // чипс строки (`action-bar-primary`) — тот же вход, что у `Cmd/Ctrl+Enter`.
  // Раньше пункт меню был вторым способом потратить токены, и эта спека ждала
  // диалог прямо из меню.
  const primary = page.getByTestId('action-bar-primary');
  await expect(primary).toHaveAttribute('aria-label', /Хранитель мира|Мир/);
  await primary.click();

  // Мир уже закрыт, поэтому повторный запуск сначала спрашивает подтверждение
  // (`stageRerunConfirm`): дифф применится повторно, и автор должен это знать.
  // Диалог этапа открывается после решения, а не вместо него.
  const confirm = page.getByRole('dialog', { name: /Перезапустить «Мир»/ });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Перезапустить', exact: true }).click();

  // Тот же диалог этапа, что у остальных агентов: собранный промпт Хранителя
  // мира, шаг вставки ответа и пустой журнал вызовов API.
  const dialog = page.getByRole('dialog', { name: /Внешний чат: Хранитель мира/ });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Скопируйте промпт');
  // Промпт именно Хранителя мира: JSON-дифф сущностей, а не текст прозы.
  await expect(dialog).toContainText('charactersToCreate');
  await expect(dialog.getByPlaceholder(/Вставьте сюда ответ/)).toBeVisible();
  expect(apiCalls).toEqual([]);
});
