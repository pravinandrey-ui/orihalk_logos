import { describe, expect, it } from 'vitest';
import {
  isNewer,
  isOfficialReleasePage,
  isOfficialReleaseUrl,
  REPOSITORY_URL,
} from './updateGuard';

describe('проверка официального источника обновлений', () => {
  it('принимает только файлы официального репозитория', () => {
    const official = `${REPOSITORY_URL}/releases/download/v0.6.22/orichalc-logos-0.6.22-win-x64.exe`;
    expect(isOfficialReleaseUrl(official)).toBe(true);
    expect(isOfficialReleaseUrl('https://github.com/other/repo/releases/download/v1/a.exe')).toBe(
      false
    );
    expect(isOfficialReleaseUrl('http://github.com/pravinandrey-ui/orihalk_logos/releases/download/v1/a.exe')).toBe(
      false
    );
    expect(isOfficialReleaseUrl('https://evil.example/pravinandrey-ui/orihalk_logos')).toBe(false);
    expect(isOfficialReleaseUrl('not a url')).toBe(false);
  });

  it('принимает только страницу тега официального репозитория', () => {
    expect(isOfficialReleasePage(`${REPOSITORY_URL}/releases/tag/v0.6.22`, 'v0.6.22')).toBe(true);
    expect(isOfficialReleasePage(`${REPOSITORY_URL}/releases/tag/v0.6.22`, 'v0.6.21')).toBe(false);
    expect(isOfficialReleasePage('https://github.com/evil/repo/releases/tag/v0.6.22', 'v0.6.22')).toBe(
      false
    );
  });
});

describe('сравнение версий', () => {
  it('видит новее и не путает патч с мажором', () => {
    expect(isNewer('v0.6.22', '0.6.21')).toBe(true);
    expect(isNewer('0.7.0', '0.6.99')).toBe(true);
    expect(isNewer('1.0.0', '0.9.9')).toBe(true);
    expect(isNewer('0.6.21', '0.6.21')).toBe(false);
    expect(isNewer('0.6.20', '0.6.21')).toBe(false);
  });
});
