import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BRAND } from '../brand';

/**
 * Страж адреса репозитория.
 *
 * Адрес — один (`BRAND.links.repository`), но `package.json`, `SECURITY.md`,
 * `NOTICE`, `index.html` и `vercel.json` читает не TypeScript, а человек,
 * сборщик или GitHub. Копия адреса в них неизбежна, поэтому её сверяет тест, а не
 * «на честном слове»: разъехавшаяся ссылка на релизы уводит автора в пустоту.
 *
 * Здесь же защищается **слаг данных**: `BRAND.slug` — имя IndexedDB, префикс
 * ключей и формат конвертов бэкапа. Имя репозитория (`orihalk_logos`) и слаг
 * (`orichalc-logos`) — разные вещи, и их совпадение никто не гарантирует.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

// Домен-призрак склеен нарочно: страж адресов сканирует и этот тест, а
// упоминание в тексте он считает обещанием витрины. Запрет — в
// `scripts/check-repo-links.mjs`.
const GHOST_HOST = ['orichalc-logos', 'app'].join('.');

function read(relPath: string): string {
  return readFileSync(resolve(ROOT, relPath), 'utf8');
}

/** Путь `owner/repo` — то, что нужно api.github.com и endpoint'у updater'а. */
const REPO_PATH = new URL(BRAND.links.repository).pathname.replace(/^\//, '');

describe('адрес репозитория', () => {
  it('все ссылки выведены из одного адреса', () => {
    const repo = BRAND.links.repository;
    expect(BRAND.links.releases).toBe(`${repo}/releases`);
    expect(BRAND.links.issues).toBe(`${repo}/issues`);
    expect(BRAND.links.discussions).toBe(`${repo}/discussions`);
    expect(BRAND.links.license).toBe(`${repo}/blob/main/LICENSE`);
    expect(BRAND.links.securityAdvisories).toBe(`${repo}/security/advisories/new`);
    // Атрибуция OpenRouter: домена нет, значит это адрес репозитория.
    expect(BRAND.attribution.referer).toBe(repo);
  });

  it('package.json объявляет тот же адрес', () => {
    const pkg = JSON.parse(read('package.json')) as {
      repository?: { url?: string };
      bugs?: { url?: string };
      homepage?: string;
    };
    expect(pkg.repository?.url).toBe(BRAND.links.repository);
    expect(pkg.bugs?.url).toBe(BRAND.links.issues);
    expect(pkg.homepage).toBe(BRAND.links.repository);
  });

  it('правовые тексты называют тот же репозиторий', () => {
    expect(read('SECURITY.md')).toContain(REPO_PATH);
    expect(read('NOTICE')).toContain(BRAND.links.repository);
    expect(read('NOTICE')).toContain(BRAND.links.issues);
    expect(read('NOTICE')).not.toContain(GHOST_HOST);
  });

  it('соцпревью и og-адреса не обещают несуществующий домен', () => {
    const html = read('index.html');
    expect(html).toContain(`<meta property="og:url" content="${BRAND.links.repository}" />`);
    expect(html).toContain(
      `<meta property="og:image" content="https://raw.githubusercontent.com/${REPO_PATH}/main/public/og-image.png" />`
    );
    expect(html).not.toContain(GHOST_HOST);
  });

  it('слаг данных не переименовывается вместе с репозиторием', () => {
    // Смена слага = потеря существующих книг: имя IndexedDB, префикс ключей,
    // пространство имён и имя файлов драйвера растут отсюда.
    expect(BRAND.slug).toBe('orichalc-logos');
    expect(BRAND.keyPrefix).toBe('orichalc-logos-');
    expect(BRAND.namespace).toBe('orichalc-logos:');
  });
});
