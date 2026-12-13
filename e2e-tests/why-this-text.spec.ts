import { expect, test } from './fixtures/app';
import { gotoApp, seedBook } from './fixtures/book';
import { openRadixMenu } from './helpers/radixMenu';

/**
 * Панель «Почему текст такой» — один экран диагностики главы.
 *
 * Здесь проверяется не расчёт (он покрыт `utils/__tests__/whyThisText.test.ts`),
 * а сборка: меню «…» → «Проверки и правка» → панель, и то, что автор видит
 * профиль книги, запреты главы, провенанс прогона и замечания проверок.
 */
test('панель «Почему текст такой» показывает профиль, запреты и проверки главы', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, {
    id: 'e2e-why-text',
    title: 'Почему',
    genre: 'Детектив',
    synopsis: 'Тест панели диагностики.',
    targetChapterCount: 4,
    finaleConfig: {
      mode: 'closed',
      lastPlan: {
        mode: 'closed',
        completeness: 60,
        verdict: 'План есть',
        suggestions: [],
        threads: [],
        chapters: [
          {
            number: 4,
            title: 'Финал',
            plan: 'Закрыть тайну архива',
            closes: ['Тайна архива'],
            kind: 'existing',
          },
        ],
        chapterCountDelta: 0,
      },
    },
    chapters: [
      {
        id: 'why-ch-1',
        number: 1,
        title: 'Ночная смена',
        plan: 'Смена в архиве.',
        content:
          'Формула $x^2$ осталась на доске. Кухня пахла остывшим чаем и тем специфическим, ' +
          'ни с чем не спутаемым запахом усталости.',
        run: {
          textUpdatedAt: Date.UTC(2025, 0, 1),
          stages: [
            {
              agentId: 'writer',
              agentName: 'Писатель',
              kind: 'prose',
              channel: 'api',
              finishedAt: Date.UTC(2025, 0, 1),
              meta: {
                provider: 'deepseek',
                model: 'deepseek-chat',
                promptOverride: false,
                promptVersion: 52,
              },
            },
          ],
        },
      },
    ],
  });

  await gotoApp(page);
  const menu = await openRadixMenu(page, 'action-bar-menu');
  await menu.getByRole('menuitem', { name: 'Проверки и правка' }).hover();
  await page.getByTestId('action-bar-why-text').click();

  const dialog = page.getByTestId('why-this-text-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Глава 1. Ночная смена');

  // Профиль: жанр книги и жёсткий запрет абстракции в сенсорике для детектива.
  const profile = page.getByTestId('why-this-text-profile');
  await expect(profile).toContainText('Детектив');
  await expect(profile).toContainText('сенсорная — запрещено');

  // Контракт: план завершения закрывает линию в главе 4 — в первой её трогать нельзя.
  const contract = page.getByTestId('why-this-text-contract');
  await expect(contract).toContainText('Тайна архива');
  await expect(page.getByTestId('why-this-text-finale')).toContainText('1 из 4');

  // Блоки промпта и провенанс: что реально уходит модели и чем писали.
  await expect(page.getByTestId('why-this-text-blocks')).toContainText('Канон книги');
  await expect(page.getByTestId('why-this-text-run')).toContainText('Писатель');
  await expect(page.getByTestId('why-this-text-run')).toContainText('deepseek-chat');

  // Проверки: формула в тексте — замечание и канона, и детектора прозы.
  await expect(page.getByTestId('why-this-text-checks')).toContainText('Формула в тексте');
});
