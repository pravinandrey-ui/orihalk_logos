import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, resolve } from 'node:path';

/**
 * Страж проводки `dialogGuard`.
 *
 * Сам предикат (`utils/dialogGuard.ts`) покрыт юнит-тестами, а вот его
 * подключение — нет: плашку «Генерация ИИ» без ключа API в e2e не поднять,
 * поэтому потерять одно поле в `DialogContent` можно молча. Здесь проверяется
 * исходник: любой модал обязан идти через общий примитив с guard'ом, а верхние
 * слои — нести атрибут-исключение.
 *
 * Ручной чек-лист (плашка поверх реального запроса) остаётся за человеком, но
 * «проводка не пропала» теперь ловится автоматически.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const read = (relPath: string) => readFileSync(resolve(ROOT, relPath), 'utf8');

/**
 * Файлы, которым разрешено рендерить `Dialog`/`Sheet` Content напрямую.
 *
 * Это ровно примитивы оболочки: они же ставят `guardOutsideDismiss` и маркер
 * присутствия модала, иначе верхние слои не узнали бы, что модал открыт.
 */
const MODAL_PRIMITIVES = new Set([
  'components/ui/dialog.tsx',
  'components/ui/sheet.tsx',
  'components/ui/command.tsx',
  'components/ui/mobile-sheet.tsx',
]);

function collect(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist') continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      collect(full, out);
      continue;
    }
    if (entry.endsWith('.tsx')) out.push(relative(ROOT, full).split('\\').join('/'));
  }
  return out;
}

describe('guard подключён к общим примитивам диалогов', () => {
  it('DialogContent и SheetContent гасят клик из охраняемого слоя', () => {
    for (const file of ['components/ui/dialog.tsx', 'components/ui/sheet.tsx']) {
      const source = read(file);
      expect(source, `${file}: нужен импорт guardOutsideDismiss`).toMatch(
        /from ['"]@\/utils\/dialogGuard['"]/
      );
      expect(source, `${file}: onInteractOutside должен идти через guardOutsideDismiss`).toMatch(
        /onInteractOutside=\{guardOutsideDismiss\(/
      );
    }
  });

  it('новые модалы не обходят общий примитив', () => {
    const offenders = collect(resolve(ROOT, 'components'))
      .filter(file => !MODAL_PRIMITIVES.has(file))
      .filter(file =>
        /<(?:Dialog|Sheet)Primitive\.Content\b/.test(read(file))
      );
    expect(
      offenders,
      'Модал обязан идти через ui/dialog.tsx или ui/sheet.tsx (иначе клик по плашке ИИ его закроет)'
    ).toEqual([]);
  });
});

describe('присутствие модала считается по факту показа', () => {
  it('маркер стоит внутри Content, а не в обёртке', () => {
    for (const file of MODAL_PRIMITIVES) {
      const source = read(file);
      expect(source, `${file}: нужен <DialogPresenceMarker />`).toMatch(/DialogPresenceMarker/);
      // Хук в теле обёртки считает «открытым» каждый диалог, который вообще
      // есть в дереве: Radix рендерит Content только при `open`, а сама обёртка
      // монтируется всегда. Из-за этого плашка генерации не показывалась никогда.
      expect(
        source,
        `${file}: регистрация только маркером внутри Content`
      ).not.toMatch(/useDialogPresenceRegistration\(/);
    }
  });
});

describe('верхние слои помечены как исключение', () => {
  it('плашка активности и тосты несут data-dialog-guard', () => {
    for (const file of ['components/workspace/ApiActivityOverlay.tsx', 'components/ui/sonner.tsx']) {
      const source = read(file);
      expect(source, `${file}: нужен атрибут-исключение`).toMatch(/DIALOG_GUARD_ATTR/);
      expect(source, `${file}: атрибут должен попасть в разметку`).toMatch(
        /\[DIALOG_GUARD_ATTR\]:/
      );
    }
  });

  it('плашка кликабельна поверх модала (Radix глушит pointer-events у body)', () => {
    expect(read('components/workspace/ApiActivityOverlay.tsx')).toMatch(
      /layer-activity[^"'`]*pointer-events-auto/
    );
  });
});
