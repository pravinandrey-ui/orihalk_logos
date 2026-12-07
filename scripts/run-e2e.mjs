#!/usr/bin/env node
/**
 * Запуск e2e в выбранном режиме сервера — кросс-платформенно.
 *
 * `pnpm run test:e2e`       — dev: сервер прогревается `server.warmup`, это режим
 *                             панели Tests;
 * `pnpm run test:e2e:fast`  — `build + preview`: загрузка ~1 с, PROD-ветки реальны;
 * `pnpm run test:e2e:heavy` — только `@heavy`-спеки (замеры раскладки, два boot'а).
 *
 * Всё, что передано после `--`, уходит в Playwright как есть:
 *   pnpm run test:e2e:fast -- e2e-tests/smoke.spec.ts
 *
 * Отдельный скрипт, а не `E2E_SERVE=preview pnpm exec playwright test` в
 * `package.json`, потому что запись `VAR=value` не работает в Windows PowerShell.
 *
 * Запуск через `pnpm exec`, а не `npx`: при отсутствии бинарника `npx` молча
 * поставит playwright из реестра — и прогон пойдёт чужой версией. `pnpm exec`
 * либо берёт локальный бинарник, либо честно падает.
 */
import { spawnSync } from 'node:child_process';

const raw = process.argv.slice(2);
const onlyHeavy = raw.includes('--heavy');
const fast = onlyHeavy || raw.includes('--fast');
const passthrough = raw.filter(argument => argument !== '--fast' && argument !== '--heavy');

const args = ['playwright', 'test', ...(onlyHeavy ? ['--project=heavy'] : passthrough)];
const env = { ...process.env };
if (fast) env.E2E_SERVE = 'preview';

const result = spawnSync(process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm', ['exec', ...args], {
  stdio: 'inherit',
  env,
});

process.exit(result.status ?? 1);
