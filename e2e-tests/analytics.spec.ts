import { test, expect } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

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
  await gotoApp(page);

  await page.getByRole('navigation').getByRole('button', { name: 'Разбор', exact: true }).click();

  // «Разбор» — под-вкладки, как «Мир» и «Настройки»: на «Обзоре» только
  // авторские метрики, без длинной портянки всех карточек сразу.
  await expect(page.getByTestId('analytics-nav')).toBeVisible();
  await expect(page.getByTestId('analytics-volume')).toBeVisible();
  await expect(page.getByTestId('analytics-pace')).toBeVisible();
  await expect(page.getByTestId('analytics-verdict')).toHaveCount(0);

  // «Причины уведомлений»: вердикт, следующий шаг и свёрнутый по умолчанию
  // реестр причин.
  await page.getByTestId('analytics-nav-notifications').click();
  const verdict = page.getByTestId('analytics-verdict');
  await expect(verdict).toBeVisible();
  await expect(verdict).toContainText('Вердикт книги');
  await expect(verdict).toContainText('Написано 2 главы — судить рано');

  const diagnostics = page.getByTestId('analytics-diagnostics');
  await expect(diagnostics).toBeVisible();
  await expect(diagnostics).not.toHaveAttribute('open', '');
  await diagnostics.locator('summary').first().click();
  await expect(diagnostics).toContainText('Стиль не задан');

  const nextStep = page.getByTestId('analytics-next-step');
  await expect(nextStep).toBeVisible({ timeout: 15_000 });
  await expect(nextStep).toContainText('Следующий шаг', { timeout: 15_000 });
  await expect(nextStep).toContainText('Стиль не задан', { timeout: 15_000 });
  await expect(nextStep.getByRole('button', { name: 'Настроить стиль' })).toBeVisible({
    timeout: 15_000,
  });

  // Стиль и качество — отдельная вкладка.
  await page.getByTestId('analytics-nav-quality').click();
  await expect(page.getByTestId('analytics-style-passport')).toBeVisible();

  // «Расход по книге» — только открытая книга: суммы и честное «вызовов не было»
  // на пустой статистике. Общий итог приложения живёт в Настройках.
  await page.getByTestId('analytics-nav-spend').click();
  const spend = page.getByTestId('analytics-spend');
  await expect(spend).toBeVisible();
  await expect(spend).toContainText('Расход по книге');
  await expect(spend).toContainText('вызовов не было', { timeout: 15_000 });
  await expect(spend).toContainText('Всего по приложению — Настройки → Расход ИИ', {
    timeout: 15_000,
  });

  // «Ограничения» — честность о самих метриках, а не ошибка раздела.
  await page.getByTestId('analytics-nav-overview').click();
  const limitations = page.getByTestId('analytics-limitations');
  await expect(limitations).toBeVisible();
  await expect(limitations).toContainText('LLM-судья');
});

test('бейдж причин в рабочей зоне ведёт к реестру', async ({ page }) => {
  await seedBook(page, ANALYTICS_BOOK);
  await gotoApp(page);

  // Бейдж называет причину открытой главы и собирает остальные в «· +N».
  const badge = page.getByTestId('workspace-issues-badge');
  await expect(badge).toBeVisible();
  await expect(badge).toContainText('Стиль не задан');
  await expect(badge).toContainText(/· \+\d+/);

  await badge.click();

  // Бейдж открывает окно причин книги, а не раздел целиком: в простом режиме это
  // единственный вход к причинам, в экспертном — из окна есть «Открыть Аналитику».
  const issues = page.getByRole('dialog', { name: 'Причины уведомлений' });
  await expect(issues).toBeVisible();
  await expect(issues).toContainText('Стиль не задан');

  await issues.getByRole('button', { name: 'Открыть Аналитику' }).click();

  // Реестр и вердикт живут в разделе, на под-вкладке «Причины уведомлений».
  await expect(page.getByTestId('analytics-diagnostics')).toBeVisible();
  await expect(page.getByTestId('analytics-verdict')).toBeVisible();
});

test('действие причины открывает «Стиль и объём»', async ({ page }) => {
  await seedBook(page, ANALYTICS_BOOK);
  await gotoApp(page);

  await page.getByRole('navigation').getByRole('button', { name: 'Разбор', exact: true }).click();
  await page.getByTestId('analytics-nav-notifications').click();
  await page.getByTestId('analytics-diagnostics').locator('summary').first().click();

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
