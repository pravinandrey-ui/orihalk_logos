import { describe, it, expect } from 'vitest';
import { STORAGE_KEYS } from '../storageKeys';
import { NEVER_BACKUP, collectBackupKeys } from '../workspaceTransfer';

/**
 * Страж полноты бэкапа.
 *
 * Новая настройка легко «забывается» в экспорте: пользователь меняет компьютер,
 * импортирует бэкап — и настройка исчезает. Тест требует решения по каждому
 * ключу хранения: он либо в `collectBackupKeys()` (уезжает в бэкап), либо в
 * `NEVER_BACKUP` с причиной (секрет, кэш, служебный флаг, предпочтение устройства).
 */
const BACKUP_KEYS = new Set(collectBackupKeys());
/** Все строковые записи реестра: ключи, префикс книги и служебный флаг хранилища. */
const DECLARED_KEYS: Array<[string, string]> = Object.entries(STORAGE_KEYS).flatMap(
  ([name, value]) => (typeof value === 'string' ? [[name, value] as [string, string]] : [])
);

describe('полнота бэкапа рабочего пространства', () => {
  for (const [name, value] of DECLARED_KEYS) {
    it(`ключ «${name}» попадает в бэкап или сознательно исключён`, () => {
      const included = BACKUP_KEYS.has(value);
      const excluded = Object.prototype.hasOwnProperty.call(NEVER_BACKUP, name);
      expect(
        included || excluded,
        `Ключ ${name} = «${value}» не решён: добавьте его в collectBackupKeys() ` +
          'или в NEVER_BACKUP с причиной.'
      ).toBe(true);
      // Ключ не может быть одновременно в бэкапе и среди исключений.
      expect(included && excluded).toBe(false);
    });
  }

  it('каждое исключение описано причиной', () => {
    for (const [name, reason] of Object.entries(NEVER_BACKUP)) {
      expect(reason.trim().length, `NEVER_BACKUP: у ключа «${name}» нет причины`).toBeGreaterThan(3);
    }
  });

  it('в исключениях нет исчезнувших ключей', () => {
    const names = new Set(DECLARED_KEYS.map(([name]) => name));
    for (const name of Object.keys(NEVER_BACKUP)) {
      expect(names.has(name), `NEVER_BACKUP: ключа «${name}» нет в STORAGE_KEYS`).toBe(true);
    }
  });

  it('бэкап содержит книги, агентов и пайплайны', () => {
    expect(BACKUP_KEYS.has(STORAGE_KEYS.booksIndex)).toBe(true);
    expect(BACKUP_KEYS.has(STORAGE_KEYS.bookPrefix)).toBe(true);
    expect(BACKUP_KEYS.has(STORAGE_KEYS.agents)).toBe(true);
    expect(BACKUP_KEYS.has(STORAGE_KEYS.pipelines)).toBe(true);
    // Секреты не покидают устройство.
    expect(BACKUP_KEYS.has(STORAGE_KEYS.apiKeys)).toBe(false);
  });
});
