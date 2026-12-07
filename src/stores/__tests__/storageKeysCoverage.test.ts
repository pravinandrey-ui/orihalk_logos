import { describe, it, expect } from 'vitest';
import { KEEP_AS_IS_KEYS, STORAGE_INTERNAL_KEYS, STORAGE_KEYS } from '../../utils/storageKeys';

/**
 * Страж реестра ключей хранения.
 *
 * Переименований больше нет: все живые ключи родились под текущим брендом. У
 * каждого ключа остаётся одно решение — это данные приложения (тогда ключ
 * обязан быть в `KEEP_AS_IS_KEYS` и получить судьбу в бэкапе, `backupCompleteness`)
 * или служебная запись самого хранилища (`STORAGE_INTERNAL_KEYS`).
 */

/** Строковые ключи реестра: префиксы и служебные записи сюда тоже попадают. */
const DECLARED_KEYS: Array<[string, string]> = Object.entries(STORAGE_KEYS).flatMap(
  ([name, value]) => (typeof value === 'string' ? [[name, value] as [string, string]] : [])
);

describe('реестр ключей хранения', () => {
  const keepAsIsNames = new Set<string>(KEEP_AS_IS_KEYS);
  const internalNames = new Set<string>(STORAGE_INTERNAL_KEYS);

  for (const [name, value] of DECLARED_KEYS) {
    it(`ключ «${name}» имеет решение`, () => {
      expect(
        keepAsIsNames.has(name) || internalNames.has(name),
        `Ключ ${name} = «${value}» не покрыт: добавьте его в KEEP_AS_IS_KEYS ` +
          'или — если это служебная запись хранилища — в STORAGE_INTERNAL_KEYS.'
      ).toBe(true);
    });
  }

  it('в KEEP_AS_IS_KEYS нет записей об исчезнувших ключах', () => {
    const names = new Set(DECLARED_KEYS.map(([name]) => name));
    for (const name of KEEP_AS_IS_KEYS) {
      expect(names.has(name), `KEEP_AS_IS_KEYS: ключа «${name}» больше нет в STORAGE_KEYS`).toBe(
        true
      );
    }
  });

  it('ни один ключ не повторяется дважды', () => {
    const values = DECLARED_KEYS.map(([, value]) => value);
    expect(new Set(values).size).toBe(values.length);
  });
});
