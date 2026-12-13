/**
 * `npm run brand:svg` — пересобрать `src/assets/logo.svg` и `public/favicon.svg`
 * из кода знака.
 *
 * Почему скрипт, а не файлы «на глаз»: знак живёт в коде
 * (`src/components/brand/chosenMark.ts` + геометрия), а файлы нужны растру
 * (`npm run brand:assets`) и первому кадру вкладки. Пока файлы правились
 * руками, они описывали вариант 1, а приложение рисовало вариант 51 — снимок
 * расходился с шапкой, и заметить это можно было только глазами.
 *
 * Как читается TS без сборки: `typescript` уже в devDependencies, поэтому файлы
 * из `SOURCES` переводятся в CommonJS и складываются во временный каталог —
 * так Node грузит те же функции, что и приложение, без второго экземпляра
 * геометрии. Ни vite, ни запущенный сервер для этого не нужны.
 *
 * Источник содержимого — `src/components/brand/snapshots.ts`. Тест
 * `brandSnapshots.test.ts` сверяет файлы с ним побайтово, поэтому забытая
 * пересборка видна в `npm test`, а не в чужой og-картинке.
 */
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Файлы, из которых собирается снимок: палитра, примитивы, ленты, геометрия,
 * знак, сериализатор и сам сборщик. Список явный: обход каталога затянул бы в
 * сборку лишние модули (и их импорты вне `src/`).
 */
const SOURCES = [
  'src/utils/brandFavicon.ts',
  'src/components/brand/markPrimitives.ts',
  'src/components/brand/ribbonGeometry.ts',
  'src/components/brand/markGeometry.ts',
  'src/components/brand/chosenMark.ts',
  'src/components/brand/serialize.ts',
  'src/components/brand/snapshots.ts',
];

/** TS → CommonJS: типы и `import type` стираются, относительные пути остаются. */
async function transpile(staging) {
  for (const source of SOURCES) {
    const code = await readFile(resolve(ROOT, source), 'utf8');
    const { outputText } = ts.transpileModule(code, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
      fileName: source,
    });
    const target = resolve(staging, source.replace(/\.ts$/, '.js'));
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, outputText, 'utf8');
  }
  // Без этой метки Node считает `.js` во временном каталоге ESM (в репозитории
  // `"type": "module"`) и падает на `require` внутри транспилированного кода.
  await writeFile(resolve(staging, 'package.json'), '{ "type": "commonjs" }\n', 'utf8');
}

const staging = await mkdtemp(join(tmpdir(), 'orichalc-brand-svg-'));
try {
  await transpile(staging);
  const require = createRequire(import.meta.url);
  const { buildBrandSnapshots } = require(resolve(staging, 'src/components/brand/snapshots.js'));

  for (const snapshot of buildBrandSnapshots()) {
    await writeFile(resolve(ROOT, snapshot.path), snapshot.content, 'utf8');
    process.stdout.write(`brand:svg → ${snapshot.path}\n`);
  }
} finally {
  await rm(staging, { recursive: true, force: true });
}
