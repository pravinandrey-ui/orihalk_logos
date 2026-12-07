import { expect, test } from './fixtures/app';
import { gotoApp, registerStorageCleanup, seedBook } from './fixtures/book';
import { makeBook, makeChapter, makePipeline, makeStage } from '../src/test/factories';
import { STORAGE_KEYS } from '../src/utils/storageKeys';
import { SETTINGS_SCHEMA_VERSION } from '../src/utils/storageMigrations';

/**
 * Выключенные проверки непрерывности — честное состояние, а не «100 %».
 *
 * Раньше этап без обеих проверок возвращал нейтральный результат, и диалог
 * печатал «100 % · Текст полностью согласуется с Библией мира и каноном»: оценку
 * проверки, которой не было. Теперь диалог показывает нейтральную плашку, а шаг
 * не отмечается выполненным — иначе чипс приглашал бы повторить запуск.
 *
 * Настройки готовятся **своим же хранилищем приложения** (запись
 * `STORAGE_KEYS.settings` в версионном конверте), а не кликами по тумблерам:
 * проверяется диалог этапа, а не работа чекбоксов. Ключ API не нужен — этап
 * объявлен api-режимом, а локальная проверка ключа не требует.
 */

// Потолок времени теста — общий (e2e-tests/fixtures/app.ts → `TEST_TIMEOUT_MS`).

const BOOK = makeBook({
  id: 'continuity-disabled-book',
  title: 'Тихий канал',
  genre: 'Мистика',
  synopsis: 'Глава написана, проверка непрерывности ещё не выполнялась.',
  pipeline: makePipeline({
    id: 'continuity-disabled-pipeline',
    name: 'Проверки после текста',
    stages: [
      makeStage({ id: 'plan', agentId: 'outliner', kind: 'plan', label: 'План', icon: 'plan' }),
      makeStage({ id: 'text', agentId: 'writer', label: 'Текст', icon: 'pen' }),
      makeStage({
        id: 'continuity',
        agentId: 'continuityChecker',
        kind: 'analysis',
        label: 'Контроль непрерывности',
        icon: 'shield',
        // Ключа API в прогоне нет, а режим `auto` без ключа уводит этап во внешний
        // чат: главная кнопка открыла бы «Внешний чат: Контролер непрерывности».
        // Проверяется честное состояние пропуска, поэтому этап — api-режима.
        mode: 'api',
      }),
    ],
  }),
  chapters: [
    makeChapter({
      id: 'cd-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена: смотритель выходит к воде.',
      content: 'Ветер рвал штормовку, а море молчало.',
    }),
  ],
});

test('выключенные проверки непрерывности дают нейтральный диалог и не закрывают шаг', async ({
  page,
}) => {
  // Тумблеры живут в настройках устройства — убираем запись за собой.
  registerStorageCleanup({ localKeys: [STORAGE_KEYS.settings] });
  await page.addInitScript(
    ([key, raw]) => window.localStorage.setItem(key as string, raw as string),
    [
      STORAGE_KEYS.settings,
      JSON.stringify({
        version: SETTINGS_SCHEMA_VERSION,
        data: { continuityStructural: false, continuityLlm: false },
      }),
    ] as [string, string]
  );

  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // План и текст выполнены, поэтому текущий этап — проверка непрерывности,
  // а главное действие строки запускает именно его (одна кнопка на этап).
  const primary = page.getByTestId('action-bar-primary');
  await expect(primary).toHaveAttribute('aria-label', 'Запустить «Контроль непрерывности»');
  await primary.click();

  // Диалог не оценивает текст: ни индекса, ни «текст согласуется с каноном».
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('heading', { name: 'Контроль непрерывности (Continuity Checker)' })
  ).toBeVisible();
  await expect(dialog).toContainText('Проверки непрерывности выключены');
  await expect(dialog).not.toContainText('Текст полностью согласуется с Библией мира и каноном');

  // Один выход у модала — крестик шапки (`dialog-close`); второй «Закрыть» в
  // подвале был тем же действием в двух местах.
  await dialog.getByTestId('dialog-close').click();
  // Шаг не отмечен выполненным: текущий этап остался тем же.
  await expect(primary).toHaveAttribute('aria-label', 'Запустить «Контроль непрерывности»');
});
