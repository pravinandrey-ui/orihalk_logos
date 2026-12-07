import { test, expect } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { enableExpertMode } from './fixtures/ui-mode';
import type { Pipeline } from '../src/types/pipeline';

/**
 * «Здоровье пайплайна» (Детали → Пайплайны) — **один** статус вместо двух.
 *
 * Замечания до запуска: пайплайн без этапа «Текст», «Мир» раньше этапа, правящего
 * текст, незнакомый плейсхолдер в переопределённом промпте и legacy-канал прогона
 * видны сразу, а «Показать этап» ведёт к строке этапа.
 *
 * Тихо = хорошо: при здоровом пайплайне и полном качестве промптов панели нет
 * вовсе — девять строк служебного текста уступают место этапам.
 */

const BROKEN_PIPELINE: Pipeline = {
  id: 'pipeline-health-check',
  name: 'Мир раньше ревизии',
  stages: [
    {
      id: 'world',
      agentId: 'entityExtractor',
      kind: 'world',
      label: 'Мир',
      icon: 'globe',
      enabled: true,
      mode: 'api',
    },
    {
      id: 'rev',
      agentId: 'reviser',
      kind: 'revision',
      label: 'Ревизия',
      icon: 'pen',
      enabled: true,
      mode: 'api',
      // Опечатка в плейсхолдере: такого токена в реестре переменных нет.
      systemPromptOverride: 'Ты редактор. Правь текст, сохраняя {{герои}}.',
    },
  ],
};

const BOOK: BookFixture = {
  id: 'book-health',
  title: 'Тихий берег',
  genre: 'Мистика',
  synopsis: 'Смотритель находит дневник, предсказывающий шторма.',
  pipeline: BROKEN_PIPELINE,
  // Legacy-канал прогона: он перекрывал режимы этапов у старых книг.
  generationChannel: 'api' as const,
  chapters: [
    {
      id: 'chapter-1',
      number: 1,
      title: 'Глава 1: Берег',
      plan: 'Пролог: смотритель выходит к воде.',
      content: 'Ветер рвал штормовку, а море молчало.',
    },
  ],
};

/**
 * Писатель на этапе «Анализ»: тип результата не совпадает с контрактом агента.
 * Это ошибка до запуска, а не совет: проза в ответ на анализ потерялась бы
 * молча (этап «выполнен», а отзыва нет).
 */
const KIND_MISMATCH_PIPELINE: Pipeline = {
  id: 'pipeline-kind-mismatch',
  name: 'Писатель на анализе',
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
    {
      id: 'mismatch',
      agentId: 'writer',
      kind: 'analysis',
      label: 'Разбор',
      icon: 'star',
      enabled: true,
      mode: 'api',
    },
  ],
};

/** Книга на встроенном пресете: ни замечаний, ни правок промптов. */
const HEALTHY_BOOK: BookFixture = {
  id: 'book-health-ok',
  title: 'Соляной ветер',
  genre: 'Мистика',
  synopsis: 'Смотритель гасит маяк и уходит в подвал.',
  chapters: [
    {
      id: 'chapter-health-ok-1',
      number: 1,
      title: 'Глава 1: Смена',
      plan: 'Пролог: смотритель гасит свет.',
      content: 'Маяк включился сам, хотя смотритель спал.',
    },
  ],
};

async function openPipelines(page: import('@playwright/test').Page): Promise<void> {
  await page.getByRole('navigation').getByRole('button', { name: 'Детали', exact: true }).click();
  await page.getByRole('tab', { name: 'Пайплайны' }).click();
  await expect(page.getByRole('tab', { name: 'Пайплайны' })).toHaveAttribute('aria-selected', 'true');
}

test('панель «Здоровье пайплайна» показывает проблемы до запуска', async ({ page }) => {
  await seedBook(page, BOOK);
  await page.setViewportSize({ width: 1440, height: 900 });
  await enableExpertMode(page);
  await gotoApp(page);

  await openPipelines(page);

  const health = page.getByTestId('pipeline-health');
  await expect(health).toBeVisible();
  // Этап «Текст» здесь не объявлен вовсе — это контур помощников, а не поломка,
  // поэтому ошибок нет: отсутствие прозы проговаривается подсказкой. Ошибкой
  // оно остаётся только там, где этап объявлен, но выключен.
  await expect(health).toContainText('Ошибок: 0');

  await health.getByRole('button', { name: 'Показать' }).click();
  await expect(health).toContainText('Контур помощников: главу пишет автор');
  await expect(health).toContainText('«Мир» идёт раньше этапа, который правит текст');
  await expect(health).toContainText('незнакомый плейсхолдер {{герои}}');
  await expect(health).toContainText('У книги выбран канал «API»');

  // Замечание привязано к этапу: кнопка подсвечивает его строку в списке.
  await expect(health.getByRole('button', { name: 'Показать этап' })).toBeVisible();

  // Кнопка сброса возвращает режимам этапов их силу: предупреждение уходит.
  await health.getByTestId('pipeline-reset-run-channel').click();
  await expect(health).not.toContainText('У книги выбран канал');
});

test('несовместимый тип результата виден до запуска, а не после', async ({ page }) => {
  await seedBook(page, { ...HEALTHY_BOOK, id: 'book-kind-mismatch', pipeline: KIND_MISMATCH_PIPELINE });
  await page.setViewportSize({ width: 1440, height: 900 });
  await enableExpertMode(page);
  await gotoApp(page);

  await openPipelines(page);

  const health = page.getByTestId('pipeline-health');
  await expect(health).toBeVisible();
  // Ошибка, а не предупреждение: несовпадение гарантированно теряет ответ.
  await expect(health).toContainText('Ошибок: 1');

  await health.getByRole('button', { name: 'Показать' }).click();
  await expect(health).toContainText('Результат этапа не сохранится');
});

test('здоровый пайплайн и полное качество промптов — панели нет', async ({ page }) => {
  await seedBook(page, HEALTHY_BOOK);
  await page.setViewportSize({ width: 1440, height: 900 });
  await enableExpertMode(page);
  await gotoApp(page);

  await openPipelines(page);

  // Тихо = хорошо: две плашки об одном состоянии (зелёная «Пайплайн согласован…»
  // и отдельный блок «Качество промптов» с семью строками) больше не появляются.
  await expect(page.getByTestId('pipeline-health')).toHaveCount(0);
  await expect(page.getByTestId('prompt-quality-issues')).toHaveCount(0);
  // Служебный текст не занимает место — вместо него сразу этапы: первая карточка
  // названа своим номером (у встроенного пресета чекбокса нет вовсе).
  await expect(page.getByRole('group', { name: 'Этап 1 из 5: План' })).toBeVisible();
});
