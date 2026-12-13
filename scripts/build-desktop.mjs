#!/usr/bin/env node
/**
 * Сборка main-процесса Electron и двух preload-мостов.
 *
 * `dist-desktop/main.cjs` — main + локальный сервер + тот же `/api`-middleware,
 * что у Vite preview. `electron` и `undici` — внешние: первый даёт сам Electron,
 * второй лежит в production-зависимостях и нужен для исходящего прокси.
 *
 * `preload.cjs` — мост главного окна (`window.orihalkDesktop`).
 *
 * У встроенного чата своего preload нет: им управляет React-панель главного
 * окна через IPC, а сам `WebContentsView` работает без Node.
 */
import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'dist-desktop');

mkdirSync(OUT_DIR, { recursive: true });

const shared = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron', 'undici'],
  sourcemap: true,
  logLevel: 'info',
  define: {
    'process.env.NODE_ENV': '"production"',
  },
  banner: {
    js: '/* Сгенерировано scripts/build-desktop.mjs — руками не править. */',
  },
};

await build({
  ...shared,
  entryPoints: [path.join(ROOT, 'desktop', 'main.ts')],
  outfile: path.join(OUT_DIR, 'main.cjs'),
});

await build({
  ...shared,
  entryPoints: [path.join(ROOT, 'desktop', 'preload.ts')],
  outfile: path.join(OUT_DIR, 'preload.cjs'),
});

console.log('dist-desktop: main.cjs, preload.cjs готовы');
