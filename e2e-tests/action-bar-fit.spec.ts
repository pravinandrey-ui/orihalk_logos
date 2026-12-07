import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook } from './fixtures/book';
import { makeBook, makeChapter, makePipeline, makeStage } from '../src/test/factories';

/**
 * Строка действий рабочей зоны — ровно 48px и одна строка из четырёх зон:
 * «Глава N · статус», запуск (непрерывная генерация и канал), чипсы пайплайна и
 * меню «…».
 *
 * Запуск этапа живёт в чипсе: текущий чипс — главная кнопка строки, отдельного
 * CTA справа больше нет.
 *
 * Проверяем не на глаз, а прямоугольниками: элементы не выходят за строку и не
 * пересекаются между собой. Длинное название этапа обрезается подписью текущего
 * чипса (`max-w-[7rem]`), а не растягивает строку.
 *
 * Тяжесть: каждая ширина — свой кейс с полным boot'ом и замерами раскладки,
 * поэтому спека помечена `@heavy` и локально идёт только явно:
 * `npx playwright test --project=heavy`.
 */

const BOOK = makeBook({
  id: 'action-bar-fit-book',
  title: 'Геометрия строки',
  synopsis: 'Книга для проверки геометрии строки действий.',
  // Незакрытый этап оставлен намеренно: на закрытой главе главного действия нет
  // (`resolveCurrentStageIndex` → `-1`), вместо чипса стоит статус «Глава
  // завершена», и проверять геометрию строки вокруг главной кнопки не на чем.
  pipeline: makePipeline({
    id: 'action-bar-fit-pipeline',
    name: 'Проверки после текста',
    stages: [
      makeStage({ id: 'plan', agentId: 'outliner', kind: 'plan', label: 'План', icon: 'plan' }),
      makeStage({ id: 'text', agentId: 'writer', label: 'Текст', icon: 'pen' }),
      makeStage({
        id: 'continuity',
        agentId: 'continuityChecker',
        kind: 'analysis',
        label: 'Контроль',
        icon: 'shield',
      }),
    ],
  }),
  chapters: [
    makeChapter({
      id: 'abf-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена.',
      content: 'Текст первой главы.',
    }),
  ],
});

/**
 * Текущий этап с самым длинным названием из реальных: подпись «Запустить
 * «Контроль непрерывности»» обязана обрезаться, а не растягивать строку.
 */
const LONG_STAGE_BOOK = makeBook({
  id: 'action-bar-fit-long-stage',
  title: 'Длинная подпись',
  synopsis: 'Книга с длинным названием текущего этапа.',
  pipeline: makePipeline({
    id: 'action-bar-fit-pipeline',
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
      }),
    ],
  }),
  chapters: [
    makeChapter({
      id: 'abf-ch-2',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена.',
      content: 'Текст первой главы.',
    }),
  ],
});

/** Допуск субпиксельных округлений браузера. */
const TOLERANCE = 0.5;

interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

async function rectOf(page: Page, testId: string): Promise<Rect> {
  return page.getByTestId(testId).evaluate(element => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
  });
}

/** Ширина общего пересечения двух прямоугольников по горизонтали. */
function overlap(a: Rect, b: Rect): number {
  return Math.min(a.right, b.right) - Math.max(a.left, b.left);
}

/** Элемент внутри строки и не поверх соседа — общий инвариант для всех ширин. */
function expectInside(bar: Rect, name: string, rect: Rect): void {
  expect(rect.left, `${name}: левый край вышел за строку`).toBeGreaterThanOrEqual(
    bar.left - TOLERANCE
  );
  expect(rect.right, `${name}: правый край вышел за строку`).toBeLessThanOrEqual(
    bar.right + TOLERANCE
  );
  expect(rect.top, `${name}: верх вышел за строку`).toBeGreaterThanOrEqual(bar.top - TOLERANCE);
  expect(rect.bottom, `${name}: низ вышел за строку`).toBeLessThanOrEqual(
    bar.bottom + TOLERANCE
  );
}

test.describe('строка действий: геометрия', { tag: '@heavy' }, () => {
  for (const width of [1280, 1024]) {
    test(`на ${width}px зоны строки действий не пересекаются и лежат внутри строки`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await seedBook(page, BOOK);
      await gotoApp(page);

      const bar = await rectOf(page, 'action-bar');
      const chapter = await rectOf(page, 'chapter-indicator');
      const chip = await rectOf(page, 'pipeline-current-stage');
      const pipeline = await rectOf(page, 'pipeline-stepper');
      const channel = await rectOf(page, 'stage-channel-switch');
      const continuous = await rectOf(page, 'action-bar-continuous');
      const primary = await rectOf(page, 'action-bar-primary');
      const menu = await rectOf(page, 'action-bar-menu');

      expectInside(bar, 'chapter-indicator', chapter);
      expectInside(bar, 'pipeline-current-stage', chip);
      expectInside(bar, 'stage-channel-switch', channel);
      expectInside(bar, 'action-bar-continuous', continuous);
      expectInside(bar, 'action-bar-primary', primary);
      expectInside(bar, 'action-bar-menu', menu);

      // Порядок строки: запуск (прогон → канал), распор, затем чипсы и «…».
      const zones: Array<[string, Rect]> = [
        ['action-bar-continuous', continuous],
        ['stage-channel-switch', channel],
        ['pipeline-stepper', pipeline],
        ['action-bar-menu', menu],
      ];
      for (let index = 1; index < zones.length; index += 1) {
        const [prevName, prev] = zones[index - 1];
        const [name, rect] = zones[index];
        expect(
          overlap(prev, rect),
          `${name} пересекается с ${prevName} на ${overlap(prev, rect)}px`
        ).toBeLessThanOrEqual(TOLERANCE);
      }

      // Главное действие — сам чипс: он лежит внутри зоны чипсов, а не отдельной
      // кнопкой справа.
      expectInside(pipeline, 'action-bar-primary', primary);
    });

    test(`на ${width}px длинное название этапа не вылезает за строку`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await seedBook(page, LONG_STAGE_BOOK);
      await gotoApp(page);

      const primary = page.getByTestId('action-bar-primary');
      await expect(primary).toHaveAttribute('aria-label', 'Запустить «Контроль непрерывности»');

      const bar = await rectOf(page, 'action-bar');
      const primaryRect = await rectOf(page, 'action-bar-primary');
      const continuous = await rectOf(page, 'action-bar-continuous');
      const menu = await rectOf(page, 'action-bar-menu');

      expectInside(bar, 'action-bar-primary', primaryRect);
      expectInside(bar, 'action-bar-continuous', continuous);
      expectInside(bar, 'action-bar-menu', menu);
      expect(
        overlap(primaryRect, continuous),
        `длинная подпись наехала на «Непрерывную генерацию» на ${overlap(
          primaryRect,
          continuous
        )}px`
      ).toBeLessThanOrEqual(TOLERANCE);
    });
  }
});
