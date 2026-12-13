import { expect, test } from './fixtures/app';
import { dropLegacyBookOnNextLoad, gotoApp, seedBook } from './fixtures/book';
import { makeBook, makeChapter, makePipeline, makeStage } from '../src/test/factories';

/**
 * Отметка этапа анализа живёт в книге (`Chapter.stageMarks`), а не в памяти
 * рабочей зоны.
 *
 * Книга приходит с отметкой «Критик отработал по первой главе», план и текст
 * главы непустые. Поэтому текущим этапом обязан быть следующий — «Мир», а не
 * критика. После перезапуска приложения (localStorage пуст, книга читается из
 * IndexedDB) картина та же: до персистентности отметка терялась, и автор снова
 * видел «Критику» текущей.
 */

const BOOK = makeBook({
  id: 'stage-marks-book',
  title: 'Отметка этапа',
  genre: 'Мистика',
  synopsis: 'Глава написана, критик по ней уже отработал.',
  // Библия не актуализирована ни по одной главе: иначе «Мир» считался бы
  // пройденным по провенансу и текущим этапом стал бы первый попавшийся.
  bibleActualizedThroughChapter: 0,
  pipeline: makePipeline({
    id: 'stage-marks-pipeline',
    name: 'План, текст, критика, мир',
    stages: [
      makeStage({ id: 'plan', agentId: 'outliner', kind: 'plan', label: 'План', icon: 'plan' }),
      makeStage({ id: 'text', agentId: 'writer', label: 'Текст', icon: 'pen' }),
      makeStage({
        id: 'critique',
        agentId: 'critic',
        kind: 'analysis',
        label: 'Критика',
        icon: 'star',
      }),
      makeStage({
        id: 'world',
        agentId: 'entityExtractor',
        kind: 'world',
        label: 'Мир',
        icon: 'world',
      }),
    ],
  }),
  chapters: [
    makeChapter({
      id: 'sm-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена: смотритель выходит к воде.',
      content: 'Ветер рвал штормовку, а море молчало.',
      stageMarks: { analysis: { critic: 1 } },
    }),
  ],
});

test('отметка анализа читается из книги и переживает перезагрузку', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Отметка закрыла критику: текущий этап — «Мир», а не «Критика». Текущий чипс
  // — главное действие строки, поэтому его доступное имя это «Запустить».
  await expect(page.locator('[data-chip-id="world"]')).toHaveAttribute(
    'aria-label',
    'Запустить «Мир»'
  );
  await expect(page.getByTestId('pipeline-stage-chip-critique')).toHaveAttribute(
    'aria-label',
    'Критика: выполнен'
  );

  // Второй запуск: книга читается из IndexedDB, память рабочей зоны пуста.
  await dropLegacyBookOnNextLoad(page, BOOK.id);
  await gotoApp(page);

  await expect(page.locator('[data-chip-id="world"]')).toHaveAttribute(
    'aria-label',
    'Запустить «Мир»'
  );
  await expect(page.getByTestId('pipeline-stage-chip-critique')).toHaveAttribute(
    'aria-label',
    'Критика: выполнен'
  );
});

/**
 * Тот же факт «этап отработал» для всей аналитики и ревизии: непрерывный прогон
 * отмечает «Непрерывность», «Бета-отзыв», «Критику» и «Ревизию» в
 * `Chapter.stageMarks`, а не в памяти рабочей зоны.
 *
 * Считаем по счётчику «▾» (`выполнено N из M`), а не по отдельным чипсам: в
 * строке 48px живёт окно «предыдущий — текущий — следующий», и длинный пайплайн
 * прячет часть чипсов в список.
 */
const RUN_MARKS_BOOK = makeBook({
  id: 'stage-marks-run-book',
  title: 'Отметки прогона',
  genre: 'Мистика',
  synopsis: 'Аналитика и ревизия отработали, мир ещё нет.',
  bibleActualizedThroughChapter: 0,
  pipeline: makePipeline({
    id: 'stage-marks-run-pipeline',
    name: 'Полный прогон',
    stages: [
      makeStage({ id: 'plan', agentId: 'outliner', kind: 'plan', label: 'План', icon: 'plan' }),
      makeStage({ id: 'text', agentId: 'writer', kind: 'prose', label: 'Текст', icon: 'pen' }),
      makeStage({
        id: 'critique',
        agentId: 'critic',
        kind: 'analysis',
        label: 'Критика',
        icon: 'star',
      }),
      makeStage({
        id: 'continuity',
        agentId: 'continuityChecker',
        kind: 'analysis',
        label: 'Непрерывность',
        icon: 'shield',
      }),
      makeStage({
        id: 'beta',
        agentId: 'betaReader',
        kind: 'analysis',
        label: 'Бета-отзыв',
        icon: 'message',
      }),
      makeStage({
        id: 'revision',
        agentId: 'reviser',
        kind: 'revision',
        label: 'Ревизия',
        icon: 'wand',
      }),
      makeStage({
        id: 'world',
        agentId: 'entityExtractor',
        kind: 'world',
        label: 'Мир',
        icon: 'globe',
      }),
    ],
  }),
  chapters: [
    makeChapter({
      id: 'smr-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена: смотритель выходит к воде.',
      content: 'Ветер рвал штормовку, а море молчало.',
      stageMarks: {
        analysis: { critic: 1, continuityChecker: 1, betaReader: 1 },
        revision: { reviser: 1 },
      },
    }),
  ],
});

test('отметки анализа и ревизии читаются из книги после перезагрузки', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, RUN_MARKS_BOOK);
  await gotoApp(page);

  // Шесть этапов закрыты провенансом, открыт только «Мир» — он последний.
  await expect(page.getByTestId('pipeline-stage-list')).toHaveAttribute(
    'aria-label',
    'Все этапы пайплайна: выполнено 6 из 7'
  );
  await expect(page.locator('[data-chip-id="world"]')).toHaveAttribute(
    'aria-label',
    'Запустить «Мир»'
  );

  // Второй запуск: книга читается из IndexedDB, память рабочей зоны пуста.
  await dropLegacyBookOnNextLoad(page, RUN_MARKS_BOOK.id);
  await gotoApp(page);

  await expect(page.getByTestId('pipeline-stage-list')).toHaveAttribute(
    'aria-label',
    'Все этапы пайплайна: выполнено 6 из 7'
  );
});
