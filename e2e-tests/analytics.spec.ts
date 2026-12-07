import { test, expect } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { enableExpertMode } from './fixtures/ui-mode';

/**
 * «Аналитика» — слой чтения: раздел отвечает на два вопроса — в каких условиях
 * писался текст (провенанс прогона) и почему глава или книга удалась/просела
 * (реестр причин с достоверностью).
 *
 * Проверяем три обещания раздела: он собирается из книги без вызовов API
 * (вердикт + причины + ограничения), бейдж рабочей зоны ведёт прямо к причинам,
 * а действие причины уводит в существующий диалог лечения, а не в копию.
 */

/**
 * Провенанс прогона «Текста» в первой главе.
 *
 * Это признак «книга начата» для бейджа рабочей зоны (`utils/issueRelevance.ts`):
 * советовать бриф и стиль раньше, чем книга начала писаться, бессмысленно. Реестр
 * «Аналитики» от этого не фильтруется — «Стиль не задан» остаётся и в нём.
 */
const PROSE_RUN = {
  textUpdatedAt: Date.UTC(2025, 0, 1),
  stages: [
    {
      agentId: 'writer',
      kind: 'prose' as const,
      channel: 'api' as const,
      finishedAt: Date.UTC(2025, 0, 1),
      meta: {
        provider: 'deepseek',
        model: 'deepseek-chat',
        promptOverride: false,
        promptVersion: 1,
      },
    },
  ],
};

/**
 * Книга без стиля, брифа и плана: причин уровня «факт» заведомо хватает.
 *
 * Жанр намеренно не сводится к канону («Заметки»): иначе миграция восстановит
 * `selectedGenres` из свободного поля, и причина «Стиль не задан» не появится.
 */
const ANALYTICS_BOOK: BookFixture = {
  id: 'book-analytics',
  title: 'Соляной маяк',
  genre: 'Заметки',
  synopsis: 'Смотритель маяка ищет пропавшего брата.',
  chapters: [
    {
      id: 'chapter-1',
      number: 1,
      title: 'Ночная смена',
      content: 'Маяк включился сам. Виктор стоял на причале и слушал, как волна бьёт в сваи.',
      run: PROSE_RUN,
    },
    {
      id: 'chapter-2',
      number: 2,
      title: 'Пустой причал',
      content: 'Утром на причале не было ни одной лодки. Только соль и следы босых ног.',
    },
  ],
};

test('вкладка «Аналитика» собирает вердикт, причины и ограничения', async ({ page }) => {
  await seedBook(page, ANALYTICS_BOOK);
  await enableExpertMode(page);
  await gotoApp(page);

  await page.getByRole('navigation').getByRole('button', { name: 'Аналитика', exact: true }).click();

  // Вердикт: две написанные главы — «судить рано», а не ложный «идёт по плану».
  const verdict = page.getByTestId('analytics-verdict');
  await expect(verdict).toBeVisible();
  await expect(verdict).toContainText('Вердикт книги');
  await expect(verdict).toContainText('Написано 2 главы — судить рано');

  // Реестр причин: стиль не задан — это факт по данным книги.
  const diagnostics = page.getByTestId('analytics-diagnostics');
  await expect(diagnostics).toBeVisible();
  await expect(diagnostics).toContainText('Стиль не задан');

  // «Следующий шаг» — первая причина, у которой есть куда вести, и ровно одна
  // кнопка перехода. Причина без действия шагом быть не может.
  // Раздел тяжёлый (десяток секций + данные книги), поэтому здесь и ниже
  // запас по времени больше дефолтных 5 с.
  const nextStep = page.getByTestId('analytics-next-step');
  await expect(nextStep).toBeVisible({ timeout: 15_000 });
  await expect(nextStep).toContainText('Следующий шаг', { timeout: 15_000 });
  await expect(nextStep).toContainText('Стиль не задан', { timeout: 15_000 });
  await expect(nextStep.getByRole('button', { name: 'Настроить стиль' })).toBeVisible({
    timeout: 15_000,
  });

  // Паспорт стиля и объём/расход — перенесённые карточки витрины.
  await expect(page.getByTestId('analytics-style-passport')).toBeVisible();
  await expect(page.getByTestId('analytics-volume')).toBeVisible();

  // «Расход по книге» — только открытая книга: суммы и честное «вызовов не было»
  // на пустой статистике. Общий итог приложения живёт в Настройках.
  const spend = page.getByTestId('analytics-spend');
  await expect(spend).toBeVisible();
  await expect(spend).toContainText('Расход по книге');
  await expect(spend).toContainText('вызовов не было', { timeout: 15_000 });
  await expect(spend).toContainText('Всего по приложению — Настройки → Статистика токенов', {
    timeout: 15_000,
  });

  // «Ограничения» — честность о самих метриках, а не ошибка раздела.
  const limitations = page.getByTestId('analytics-limitations');
  await expect(limitations).toBeVisible();
  await expect(limitations).toContainText('LLM-судья');
});

test('бейдж причин в рабочей зоне ведёт к реестру', async ({ page }) => {
  await seedBook(page, ANALYTICS_BOOK);
  await enableExpertMode(page);
  await gotoApp(page);

  // Бейдж называет причину открытой главы и собирает остальные в «· +N».
  const badge = page.getByTestId('workspace-issues-badge');
  await expect(badge).toBeVisible();
  await expect(badge).toContainText('Стиль не задан');
  await expect(badge).toContainText(/· \+\d+/);

  await badge.click();

  // Бейдж открывает окно причин книги, а не раздел целиком: в простом режиме это
  // единственный вход к причинам, в экспертном — из окна есть «Открыть Аналитику».
  const issues = page.getByRole('dialog', { name: 'Причины' });
  await expect(issues).toBeVisible();
  await expect(issues).toContainText('Стиль не задан');

  await issues.getByRole('button', { name: 'Открыть Аналитику' }).click();

  // Реестр и вердикт живут в разделе — второй копии в окне нет.
  await expect(page.getByTestId('analytics-diagnostics')).toBeVisible();
  await expect(page.getByTestId('analytics-verdict')).toBeVisible();
});

test('действие причины открывает «Стиль и объём»', async ({ page }) => {
  await seedBook(page, ANALYTICS_BOOK);
  await enableExpertMode(page);
  await gotoApp(page);

  await page.getByRole('navigation').getByRole('button', { name: 'Аналитика', exact: true }).click();

  // Та же кнопка есть и в «Следующем шаге», поэтому клик адресуем реестру причин.
  await page
    .getByTestId('analytics-diagnostics')
    .getByRole('button', { name: 'Настроить стиль' })
    .click();

  // Кнопка не рисует второй диалог: она открывает тот, что живёт в рабочей зоне.
  // Заголовок — «Стиль книги»: то, что настроено сейчас, а не «литературный стиль».
  const dialog = page.getByRole('dialog', { name: /Стиль книги/ });
  await expect(dialog).toBeVisible();
});
