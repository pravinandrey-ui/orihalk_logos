import { defineConfig } from '@playwright/test';
import ports from './launcher/ports.json' with { type: 'json' };

/**
 * Наш конфиг: CI и локальный прогон «как в CI».
 *
 * **Два режима сервера.** Настоящая причина прежних таймаутов — стоимость
 * загрузки в dev: Vite собирает граф модулей по требованию, и каждый новый
 * контекст платит за сотни модулей. Отсюда два независимых лечения:
 *
 *  - `E2E_SERVE=dev` (по умолчанию) — то, что видит панель Tests (она запускает
 *    `pnpm run dev` сама): сервер прогревается `server.warmup` из `vite.config.ts`;
 *  - `E2E_SERVE=preview` — `build + preview`: загрузка ~1 с и настоящие PROD-ветки
 *    (service worker блокируется ниже, проверка обновлений закрыта заглушкой в
 *    `e2e-tests/fixtures/app.ts`).
 *
 * **Параллельность локально.** Контексты Playwright изолированы (свой профиль,
 * своя IndexedDB), поэтому `workers` можно поднимать и вне CI. Прежняя
 * осторожность относилась к прогону на общем origin превью, а не к контекстам;
 * уборка в фикстурах работает по своим ключам. Переопределение — `E2E_WORKERS`.
 *
 * `serviceWorkers: 'block'` — принципиально: прогон не должен ходить в сеть и не
 * должен отдавать страницу из кеша service worker'а. Иначе тест проверяет не ту
 * сборку, что лежит в рабочем дереве.
 */
/**
 * Порт — из того же источника, что у `vite.config.ts` (`launcher/ports.json`).
 * Раньше здесь стоял литерал 8080, а `vite.config.ts` мог уехать на соседний
 * порт: прогон тихо проверял бы чужой сервер. Поверх — `APP_PORT`.
 */
const PORT = Number(process.env.APP_PORT) || ports.primary;
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? `http://localhost:${PORT}`;

/**
 * `E2E_WORKERS` — число или процент. Раньше значение уходило строкой, и
 * `E2E_WORKERS=4` ронял конфиг: Playwright принимает только number или `50%`.
 */
function workersSetting(): number | string {
  const raw = process.env.E2E_WORKERS?.trim();
  if (!raw) return '50%';
  const numeric = Number(raw);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : raw;
}

/** Режим сервера: `dev` (панель Tests) или `preview` (быстрый прогон). */
const SERVE = process.env.E2E_SERVE === 'preview' ? 'preview' : 'dev';

const WEB_SERVER_COMMAND =
  SERVE === 'preview'
    ? `pnpm run build && pnpm run preview -- --port ${PORT} --strictPort`
    : 'pnpm run dev';

export default defineConfig({
  testDir: './e2e-tests',
  fullyParallel: true,
  workers: workersSetting(),
  retries: process.env.CI ? 2 : 0,
  forbidOnly: !!process.env.CI,
  // Потолок времени — страховка: реальный бюджет ставит фикстура
  // (`e2e-tests/fixtures/app.ts`), чтобы не зависеть от конфига панели Tests.
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: BASE_URL,
    // В CI ставится chromium (`pnpm exec playwright install chromium`), локально —
    // установленный Chrome. Иначе CI не найдёт браузер.
    channel: process.env.CI ? undefined : 'chrome',
    screenshot: 'only-on-failure',
    trace: 'on-first-retry',
    serviceWorkers: 'block',
  },
  webServer: {
    command: WEB_SERVER_COMMAND,
    url: BASE_URL,
    // `build + preview` поднимаем только сами: переиспользовать чужой dev-сервер
    // в этом режиме нельзя — тест проверял бы другую сборку.
    reuseExistingServer: SERVE === 'dev' && !process.env.CI,
    timeout: 180_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
  projects: [
    // Обычные спеки: быстрый фидбэк на каждый PR.
    { name: 'default', grepInvert: /@heavy/ },
    // Тяжёлые (миграция БД, геометрия строки): два boot'а и замеры раскладки.
    // Гоняем только на CI; локально запускаются явно: `--project=heavy`.
    { name: 'heavy', grep: /@heavy/ },
  ],
});
