import { describe, expect, it } from 'vitest';
import { compareVersions, isNewerVersion, normalizeVersion, parseVersion } from '../compareVersions';

/**
 * Сравнение версий: одна ошибка здесь означает «обновление не предлагается» или
 * «предлагается откат», и оба варианта выглядят как баг сервера.
 */
describe('compareVersions', () => {
  it('сравнивает по частям', () => {
    expect(compareVersions('0.5.1', '0.5.0')).toBe(1);
    expect(compareVersions('0.5.0', '0.5.1')).toBe(-1);
    expect(compareVersions('0.6.0', '0.5.9')).toBe(1);
    expect(compareVersions('1.0.0', '0.9.9')).toBe(1);
    expect(compareVersions('0.5.1', '0.5.1')).toBe(0);
  });

  it('понимает теги с `v` и неполную запись', () => {
    expect(compareVersions('v0.6.0', '0.5.1')).toBe(1);
    expect(compareVersions('1.2', '1.2.0')).toBe(0);
    expect(normalizeVersion('v0.6.0')).toBe('0.6.0');
  });

  it('ставит пре-релиз ниже стабильной версии', () => {
    expect(compareVersions('0.6.0-rc.1', '0.6.0')).toBe(-1);
    expect(compareVersions('0.6.0', '0.6.0-rc.1')).toBe(1);
    expect(compareVersions('0.6.0-rc.1', '0.6.0-rc.2')).toBe(-1);
    expect(compareVersions('0.6.0-beta', '0.6.0-alpha')).toBe(1);
  });

  it('мусорный тег считается нулевой версией, а не обновлением', () => {
    expect(parseVersion('latest')).toEqual({ major: 0, minor: 0, patch: 0, prerelease: null });
    expect(isNewerVersion('latest', '0.5.1')).toBe(false);
    expect(isNewerVersion('', '0.5.1')).toBe(false);
  });

  it('не считает равную версию обновлением', () => {
    expect(isNewerVersion('0.5.1', '0.5.1')).toBe(false);
    expect(isNewerVersion('v0.5.2', '0.5.1')).toBe(true);
  });
});
