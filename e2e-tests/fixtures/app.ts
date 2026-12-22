import { test as base, expect } from '@playwright/test';

/**
 * Общая точка входа для e2e: `test` из этого модуля, а не из `@playwright/test`.
 *
 * Здесь живут два правила, которые касаются **каждого** спека, поэтому они в
 * фикстуре, а не в конфиге прогона:
 *
 *  1. **Бюджет времени.** Холодный dev-сервер собирает граф модулей по запросу:
 *     замер дал ~85 с на первый `page.goto('/')`. Дефолтные 30 с Playwright
 *     валили любой спек сообщением «Test timeout of 30000ms exceeded», а личные
 *     `test.describe.configure({ timeout })` появились в трёх файлах из ста —
 *     ровно из-за этого долг и завёл `SLOW_TEST_TIMEOUT_MS`. Один `auto`-фикстур
 *     даёт единый токен на весь прогон, и `scripts/check-tests.mjs` держит
 *     правило машинно: спек не импортирует `test` напрямую.
 *  2. **Прогон не ходит в сеть** (`docs/TESTING.md` §8). В режиме
 *     `E2E_SERVE=preview` ветки PROD реальны, а суточная проверка обновлений
 *     включается через 5 с — без заглушки любой спек мог уйти на
 *     `api.github.com`. Заглушка стоит на всех спеках, а не только на
 *     `updates.spec.ts`; спеки обновлений регистрируют свою — Playwright берёт
 *     последний зарегистрированный маршрут, то есть их ответ.
 */
export const TEST_TIMEOUT_MS = 120_000;

type AppFixtures = {
  /** Авто-фикстур без значения: бюджет времени и заглушка сети. */
  testBudget: void;
};

export const test = base.extend<AppFixtures>({
  testBudget: [
    async ({ page }, use, testInfo) => {
      testInfo.setTimeout(TEST_TIMEOUT_MS);
      // Ответ «релиза нет» — тот же, что даёт GitHub для неподнятого тега, и
      // ровно то, что ожидает проверка обновлений («актуально»).
      await page.route('**/api.github.com/**', route =>
        route.fulfill({ status: 404, contentType: 'application/json', body: '{}' })
      );
      // Стартовый опрос не должен перекрывать каждый сценарий: спеки про него
      // сами снимают этот ответ. Обычные тесты стартуют как после «Пропустить».
      await page.addInitScript(() => {
        const key = 'orichalc.onboardingSurvey';
        if (!window.localStorage.getItem(key)) {
          window.localStorage.setItem(key, JSON.stringify({ version: 2, done: true }));
        }
        // Старые сценарии проверяют расширенный интерфейс (ИИ, настройки для
        // опытных). Новые тесты сложности переопределяют ключ своим init-script.
        const complexityKey = 'orichalc-logos-interface-complexity-v1';
        if (!window.localStorage.getItem(complexityKey)) {
          window.localStorage.setItem(complexityKey, 'extended');
        }
      });
      // Диагностический тормоз для CI-флейков: `E2E_CPU_THROTTLE=6` замедляет
      // страницу так же, как перегруженный раннер, не меняя код приложения.
      const throttle = Number(process.env.E2E_CPU_THROTTLE || 0);
      if (throttle > 0) {
        const session = await page.context().newCDPSession(page);
        await session.send('Emulation.setCPUThrottlingRate', { rate: throttle });
      }
      await use();
    },
    { auto: true },
  ],
});

export { expect };
