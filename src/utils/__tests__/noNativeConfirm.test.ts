import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** Корень `src` в POSIX-виде: сравнения путей одинаковы на Linux и Windows. */
const SRC_POSIX = SRC.split('\\').join('/');

interface SourceFile {
  /** Путь от корня проекта в POSIX-виде (не слэши ОС). */
  path: string;
  text: string;
}

/**
 * Все исходники приложения: нативный `confirm()` может появиться в любом файле.
 *
 * Путь нормализуется на этапе сбора (тот же приём, что в
 * `utils/__tests__/dialogGuardWiring.test.ts`): `readdirSync` отдаёт имена через
 * разделитель ОС, и на Windows `endsWith('pages/Index.tsx')` не совпадал бы.
 */
function collectSources(dir = SRC, out: SourceFile[] = []): SourceFile[] {
  for (const entry of readdirSync(dir)) {
    const full = resolve(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry !== '__tests__') collectSources(full, out);
      continue;
    }
    if (entry.endsWith('.tsx') || entry.endsWith('.ts')) {
      out.push({ path: full.split('\\').join('/'), text: readFileSync(full, 'utf8') });
    }
  }
  return out;
}

/**
 * Комментарии упоминают `confirm()` как то, чего больше нет, поэтому перед
 * проверкой их вырезаем: страж смотрит только на исполняемый код.
 */
const stripComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/**
 * `askConfirm(` / `resolveConfirm(` / `subscribeConfirm(` — свои, у них заглавная
 * буква после приставки, а `\bconfirm\s*\(` ловит только нативный вызов.
 */
const NATIVE_CONFIRM = /\bconfirm\s*\(/;

describe('подтверждения без нативного confirm()', () => {
  const sources = collectSources();

  it('в исходниках нет вызова window.confirm()', () => {
    const offenders = sources
      .filter(file => NATIVE_CONFIRM.test(stripComments(file.text)))
      .map(file => file.path.replace(SRC_POSIX, 'src'));

    expect(offenders).toEqual([]);
  });

  it('хост подтверждений смонтирован в главной странице', () => {
    const index = sources.find(file => file.path.endsWith('pages/Index.tsx'));
    expect(index).toBeDefined();
    expect(index!.text).toContain('<ConfirmDialogHost />');
  });
});
