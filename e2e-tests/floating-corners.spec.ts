import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { STORAGE_KEYS } from '../src/utils/storageKeys';
import { gotoApp, registerStorageCleanup, seedBook, type BookFixture } from './fixtures/book';

/**
 * Плашка «Генерация ИИ» в правом нижнем углу: **один угол на все состояния**.
 *
 * Было `right-0 xl:right-14` и скругление только слева: плашка читалась
 * продолжением колонки контекста, а над модалом уезжала в нижний левый угол —
 * то есть у одной поверхности было два места. Теперь справа 12px и снизу 12px
 * для всех четырёх состояний (пилюля, карточка, чип над модалом, карточка над
 * модалом), а над рейлом значков она осознанно ложится — правило «одинаковый
 * небольшой отступ от кромки» важнее симметрии с колонкой
 * (`docs/DESIGN_SYSTEM.md` §4.1).
 *
 * Запрос к провайдеру держим висящим: плашка живёт только пока идёт вызов.
 */

// Потолок времени теста — общий (e2e-tests/fixtures/app.ts → `TEST_TIMEOUT_MS`).

const VIEWPORTS = [
  { width: 390, height: 844, label: 'телефон' },
  { width: 768, height: 1024, label: 'планшет' },
  { width: 1024, height: 768, label: 'планшет боком' },
  { width: 1440, height: 900, label: 'десктоп' },
];

/** Отступ плашки от кромки окна — токен `ACTIVITY_*` (0.75rem = 12px). */
const CORNER_OFFSET = 12;
/** Ширина карточки — токен `ACTIVITY_CARD_WIDTH` (22.5rem = 360px). */
const CARD_WIDTH = 360;

/**
 * Критика через API: не проза, поэтому перед запросом нет вопроса о свежести
 * Библии, а текст главы уже написан — этапу есть по чему работать.
 */
const BOOK: BookFixture = {
  id: 'corners-book',
  title: 'Углы и плашки',
  genre: 'Мистика',
  synopsis: 'Книга для проверки плавающих углов интерфейса.',
  pipeline: {
    id: 'corners-pipeline',
    name: 'Только критика',
    stages: [
      {
        id: 'critique',
        agentId: 'critic',
        kind: 'analysis',
        label: 'Критика',
        icon: 'star',
        enabled: true,
        mode: 'api',
      },
    ],
  },
  chapters: [
    {
      id: 'corners-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена: город под дождём.',
      content: 'Текст первой главы, по которому работает критик.',
    },
  ],
};

/** Ключ API до загрузки: без него этап в API не стартует. */
async function seedApiKey(page: Page): Promise<void> {
  registerStorageCleanup({ localKeys: [STORAGE_KEYS.apiKeys] });
  await page.addInitScript(key => {
    window.localStorage.setItem(key as string, JSON.stringify({ deepseek: 'sk-e2e-test' }));
  }, STORAGE_KEYS.apiKeys);
}

interface Rect {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Площадь пересечения двух прямоугольников; 0 — не пересекаются. */
function overlapArea(a: Rect, b: Rect): number {
  const dx = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const dy = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return dx > 0 && dy > 0 ? Math.round(dx * dy) : 0;
}

/**
 * Ждём конца входной анимации: `animate-in slide-in-from-bottom-4` сдвигает
 * плашку на 16px вниз, пока она появляется, и замер «в середине кадра» показал
 * бы смещение, которого в покое нет. Замер геометрии имеет смысл только после
 * того, как элемент встал на место.
 *
 * Два ограничителя, без которых ожидание может никогда не кончиться:
 * бесконечные анимации (спиннер `BUSY` — `animate-spin`) отбрасываются по
 * `iterations === Infinity`, а весь остаток ограничен секундой. Плашка живёт
 * с вечным спиннером внутри, поэтому «дождаться всех анимаций» буквально
 * означало «ждать до таймаута теста» — именно так прогон и выходил за лимит.
 */
async function settle(page: Page, testId: string): Promise<void> {
  await page.getByTestId(testId).evaluate(async element => {
    const finite = element
      .getAnimations({ subtree: true })
      .filter(animation => animation.effect?.getComputedTiming().iterations !== Infinity);
    await Promise.race([
      Promise.all(finite.map(animation => animation.finished.catch(() => undefined))),
      new Promise<void>(resolve => setTimeout(resolve, 1000)),
    ]);
  });
}

/** Прямоугольник элемента или `null`, если его нет на этом экране. */
async function rectOf(page: Page, testId: string): Promise<Rect | null> {
  const locator = page.getByTestId(testId);
  if ((await locator.count()) === 0) return null;
  const box = await locator.boundingBox();
  if (!box) return null;
  return { id: testId, ...box };
}

/** Отступы прямоугольника от правой и нижней кромок окна. */
function cornerOffsets(
  rect: Rect,
  viewport: { width: number; height: number }
): { right: number; bottom: number } {
  return {
    right: Math.round(viewport.width - (rect.x + rect.width)),
    bottom: Math.round(viewport.height - (rect.y + rect.height)),
  };
}

/** Собираем плашку в живом запросе и возвращаем её прямоугольник. */
async function openActivityCard(
  page: Page,
  viewport: { width: number; height: number }
): Promise<Rect> {
  await page.setViewportSize(viewport);
  await seedApiKey(page);
  await seedBook(page, BOOK);
  // Провайдер не отвечает: запрос висит, и плашка активности остаётся видимой.
  await page.route(/api\.deepseek\.com|openrouter\.ai|api\.openai\.com/, () => {
    /* намеренно ничего: плашка нужна живой, ответа модели тест не ждёт */
  });
  await gotoApp(page);
  await page.getByTestId('action-bar-primary').click();
  // Явный таймаут: дефолтные 5 с `expect` меньше, чем стоит один кадр
  // «запрос ушёл → фаза `prepare` → плашка смонтирована» в холодном прогоне.
  await expect(page.getByTestId('api-activity-card')).toBeVisible({ timeout: 30_000 });
  await settle(page, 'api-activity-overlay');
  const overlay = await rectOf(page, 'api-activity-overlay');
  expect(overlay, 'плашка активности API должна быть видна во время запроса').not.toBeNull();
  return overlay!;
}

test('над модалом плашка — чип в правом низу, «Развернуть» открывает карточку там же', async ({
  page,
}) => {
  const viewport = { width: 1440, height: 900 };
  const overlayRect = await openActivityCard(page, viewport);
  // Карточка рабочей зоны уже в правом низу: 12px справа и снизу.
  expect(cornerOffsets(overlayRect, viewport)).toEqual({
    right: CORNER_OFFSET,
    bottom: CORNER_OFFSET,
  });

  await page.keyboard.press('Control+k');
  await expect(page.getByPlaceholder(/Поиск глав, агентов/)).toBeVisible();

  const overlay = page.getByTestId('api-activity-overlay');
  await expect(overlay).toBeVisible();
  // Над модалом по умолчанию компактный чип — но в том же углу.
  await expect(overlay).toHaveAttribute('data-compact', 'true');
  await expect(overlay).toHaveAttribute('data-modal', 'true');
  await settle(page, 'api-activity-overlay');
  const chip = await rectOf(page, 'api-activity-overlay');
  expect(cornerOffsets(chip!, viewport)).toEqual({
    right: CORNER_OFFSET,
    bottom: CORNER_OFFSET,
  });

  // «Развернуть» — карточка остаётся в том же углу, а не уезжает влево.
  await overlay.getByTestId('api-activity-expand').click();
  await expect(page.getByTestId('api-activity-card')).toBeVisible();
  await expect(page.getByTestId('api-activity-overlay')).not.toHaveAttribute(
    'data-compact',
    'true'
  );
  await settle(page, 'api-activity-overlay');
  const card = await rectOf(page, 'api-activity-overlay');
  expect(cornerOffsets(card!, viewport)).toEqual({
    right: CORNER_OFFSET,
    bottom: CORNER_OFFSET,
  });
  // Карточка над модалом — тот же размер 360px: одна геометрия у поверхности.
  expect(Math.round(card!.width)).toBe(CARD_WIDTH);

  // «Свернуть» возвращает чип, диалог остаётся открытым.
  await overlay.getByTestId('api-activity-collapse').click();
  await expect(page.getByTestId('api-activity-overlay')).toHaveAttribute('data-compact', 'true');
  await expect(page.getByPlaceholder(/Поиск глав, агентов/)).toBeVisible();

  // «Скрыть» — состояние сессии на текущий запрос: чип уходит, диалог цел.
  await page.getByTestId('api-activity-hide').click();
  await expect(page.getByTestId('api-activity-overlay')).toHaveCount(0);
  await expect(page.getByPlaceholder(/Поиск глав, агентов/)).toBeVisible();

  // Закрыли диалог — запрос всё ещё идёт, но плашку скрыли до конца вызова.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('api-activity-overlay')).toHaveCount(0);
});

test('«Свернуть» уводит карточку в пилюлю в том же правом низу', async ({ page }) => {
  const viewport = { width: 1440, height: 900 };
  await openActivityCard(page, viewport);

  await page.getByTestId('api-activity-collapse').click();
  const pill = page.getByTestId('api-activity-overlay');
  await expect(pill).toHaveAttribute('data-collapsed', 'true');
  await settle(page, 'api-activity-overlay');
  const rect = await rectOf(page, 'api-activity-overlay');
  expect(cornerOffsets(rect!, viewport)).toEqual({
    right: CORNER_OFFSET,
    bottom: CORNER_OFFSET,
  });

  await pill.getByTestId('api-activity-expand').click();
  await expect(page.getByTestId('api-activity-card')).toBeVisible();
});

for (const viewport of VIEWPORTS) {
  test(`на ${viewport.width}×${viewport.height} (${viewport.label}) плашка стоит в правом низу`, async ({
    page,
  }) => {
    // Карточка на экране: она и есть штатное состояние во время вызова.
    const overlay = await openActivityCard(page, viewport);
    const offsets = cornerOffsets(overlay, viewport);

    // Справа — всегда 12px: угол один на всех ширинах.
    expect(offsets.right, `правый отступ на ${viewport.width}px`).toBe(CORNER_OFFSET);

    const card = await rectOf(page, 'api-activity-card');
    expect(card, 'карточка плашки должна быть видна').not.toBeNull();
    // Ширина 360px, но не шире экрана с полями 12px по краям.
    const expectedWidth = Math.min(CARD_WIDTH, viewport.width - CORNER_OFFSET * 2);
    expect(Math.round(card!.width), `ширина карточки на ${viewport.width}px`).toBe(
      expectedWidth
    );

    const pill = await rectOf(page, 'format-rail-dock');
    // Пилюля форматирования — единственный вход до `lg`; на широком экране её
    // нет вовсе (там вертикальный рейл), поэтому проверка условная.
    if (viewport.width < 1024) {
      expect(pill, `на ${viewport.width}px пилюля форматирования должна быть видна`).not.toBeNull();
    }

    const tabBar = await rectOf(page, 'mobile-tab-bar');
    const neighbours = [pill, tabBar].filter((rect): rect is Rect => rect !== null);
    for (const neighbour of neighbours) {
      expect(
        overlapArea(overlay, neighbour),
        `плашка накрывает ${neighbour.id} на ${viewport.width}×${viewport.height}`
      ).toBe(0);
    }

    if (viewport.width >= 1024) {
      // На `lg` кромка свободна: тот же нижний отступ, что и правый.
      expect(offsets.bottom, `нижний отступ на ${viewport.width}px`).toBe(CORNER_OFFSET);
    }

    // Ни карточка, ни страница не скроллятся по горизонтали.
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(
      overflow.scrollWidth,
      `горизонтальный скролл: ${overflow.scrollWidth} > ${overflow.clientWidth}`
    ).toBeLessThanOrEqual(overflow.clientWidth + 1);
  });
}
