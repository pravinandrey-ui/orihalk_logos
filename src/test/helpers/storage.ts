import { vi } from 'vitest';

/**
 * Фейковое Web Storage для тестов.
 *
 * Раньше `makeStorage()` был скопирован в `stores/__tests__/useBookStore.test.ts`
 * и в другие файлы, каждый со своими нюансами. Одна реализация — одно поведение
 * (`length`, `key()`, `clear()`), и один способ подменить глобалы.
 */
export function makeStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key: string) => (map.has(key) ? (map.get(key) as string) : null),
    setItem: (key: string, value: string) => {
      map.set(key, String(value));
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    clear: () => map.clear(),
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    get length() {
      return map.size;
    },
  } as Storage;
}

/**
 * Подменяет `localStorage`/`sessionStorage` на время теста.
 * Возврат окружения обеспечивает `src/test/setup.ts` (`unstubAllGlobals`).
 */
export function stubWebStorage(initial: Record<string, string> = {}): {
  local: Storage;
  session: Storage;
} {
  const local = makeStorage(initial);
  const session = makeStorage();
  vi.stubGlobal('localStorage', local);
  vi.stubGlobal('sessionStorage', session);
  return { local, session };
}
