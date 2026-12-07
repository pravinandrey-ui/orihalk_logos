import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import {
  COMPACT_MEDIA_QUERY,
  DENSITY_ATTR,
  applyBootDensity,
  applyUiDensity,
  readStoredDensity,
  resolveDensity,
  writeDensityPreference,
} from '../uiDensity';
import { STORAGE_KEYS } from '../storageKeys';

/**
 * Плотность интерфейса — единственный источник «телефон / полный интерфейс».
 *
 * Тест держит два инварианта: чистое правило `resolveDensity` (предпочтение
 * сильнее ширины экрана, `auto` следует media query) и «второго источника нет»
 * — ширину экрана спрашивают только `utils/uiDensity.ts` и примитив
 * `hooks/useMediaQuery.ts`, а компоненты читают `useUiDensity()`.
 */

/** Минимальный `Storage`: только то, чем пользуется `localStore`. */
function fakeStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: key => data.get(key) ?? null,
    key: index => [...data.keys()][index] ?? null,
    removeItem: key => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  } as Storage;
}

/** `<html>` с атрибутами: `applyUiDensity` пишет только `data-density`. */
function stubDocument(): Map<string, string> {
  const attrs = new Map<string, string>();
  vi.stubGlobal('document', {
    documentElement: {
      getAttribute: (name: string) => attrs.get(name) ?? null,
      setAttribute: (name: string, value: string) => void attrs.set(name, value),
    },
  });
  return attrs;
}

describe('resolveDensity', () => {
  it('auto следует ширине экрана', () => {
    expect(resolveDensity('auto', true)).toBe('compact');
    expect(resolveDensity('auto', false)).toBe('full');
  });

  it('явное предпочтение сильнее ширины экрана', () => {
    expect(resolveDensity('compact', false)).toBe('compact');
    expect(resolveDensity('full', true)).toBe('full');
  });
});

describe('применение плотности', () => {
  it('пишет data-density на <html>', () => {
    const attrs = stubDocument();
    applyUiDensity('compact');
    expect(attrs.get(DENSITY_ATTR)).toBe('compact');
    applyUiDensity('full');
    expect(attrs.get(DENSITY_ATTR)).toBe('full');
  });

  it('старт выбирает компакт на телефоне', () => {
    const attrs = stubDocument();
    vi.stubGlobal('window', {
      matchMedia: () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }),
    });
    applyBootDensity();
    expect(attrs.get(DENSITY_ATTR)).toBe('compact');
  });

  it('без предпочтения на широком экране — полная раскладка', () => {
    const attrs = stubDocument();
    vi.stubGlobal('window', {
      matchMedia: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
    });
    applyBootDensity();
    expect(attrs.get(DENSITY_ATTR)).toBe('full');
  });
});

describe('предпочтение в хранилище', () => {
  it('по умолчанию — auto', () => {
    expect(readStoredDensity()).toBe('auto');
  });

  it('записанное предпочтение читается обратно', () => {
    vi.stubGlobal('localStorage', fakeStorage());
    writeDensityPreference('compact');
    expect(readStoredDensity()).toBe('compact');
    writeDensityPreference('full');
    expect(readStoredDensity()).toBe('full');
  });

  it('битое значение не ломает чтение', () => {
    const storage = fakeStorage();
    vi.stubGlobal('localStorage', storage);
    storage.setItem(STORAGE_KEYS.uiDensity, '{не json');
    expect(readStoredDensity()).toBe('auto');
  });
});

// ── Страж единственного источника ──────────────────────────────────────────

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

interface SourceFile {
  path: string;
  text: string;
}

function collectSources(dir: string, out: SourceFile[] = []): SourceFile[] {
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

/** Комментарии упоминают media query как примеры — страж смотрит только код. */
const stripComments = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/**
 * Ширину экрана спрашивают только два места: сам источник (`utils/uiDensity.ts`)
 * и примитив подписки (`hooks/useMediaQuery.ts`). Компонент, который завёл свой
 * `matchMedia('(max-width: …)')`, создаёт вторую правду о «телефоне» — и
 * раскладка начинает расходиться с `data-density`.
 */
const ALLOWED = new Set(['hooks/useMediaQuery.ts', 'utils/uiDensity.ts']);

/**
 * Запрос **ширины** в коде файла.
 *
 * Страж держит вторую правду о телефоне, а не `matchMedia` вообще: запрос
 * `(prefers-reduced-motion: reduce)` к раскладке отношения не имеет, и запрещать
 * его значило бы толкать компоненты к обходным путям. Проверяем именно
 * `max-width`/`min-width` — в `matchMedia` и в прямом вызове `useMediaQuery`.
 */
const asksWidth = (code: string): boolean =>
  /matchMedia\s*\(\s*[`'"][^`'"]*(?:max|min)-width/.test(code) ||
  /useMediaQuery\s*\(\s*[`'"][^`'"]*width/.test(code);

describe('единственный источник «телефона»', () => {
  it('компоненты и хуки не спрашивают ширину экрана сами', () => {
    const files = [
      ...collectSources(resolve(SRC, 'components')),
      ...collectSources(resolve(SRC, 'hooks')),
    ];

    const offenders = files
      .filter(file => {
        const relative = file.path.replace(`${SRC.split('\\').join('/')}/`, '');
        return !ALLOWED.has(relative);
      })
      .filter(file => asksWidth(stripComments(file.text)))
      .map(file => file.path.replace(`${SRC.split('\\').join('/')}/`, ''));

    expect(offenders).toEqual([]);
  });

  it('media query телефона описан в источнике', () => {
    expect(COMPACT_MEDIA_QUERY).toBe('(max-width: 767px)');
  });
});
