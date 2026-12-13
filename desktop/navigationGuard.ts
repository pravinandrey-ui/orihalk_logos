/**
 * Гейт навигации Electron — чистые функции без импорта `electron`, чтобы
 * проверять их unit-тестами без запуска приложения.
 *
 * Раньше `url.startsWith(allowedOrigin)` пропускал `http://127.0.0.1:32103.evil.test`
 * и `file:`/`javascript:` ссылки с подходящим префиксом. Сравниваем origin
 * разобранного URL и разрешаем только http(s).
 */

/** Возвращает канонический адрес для внешней ссылки или null для прочих схем. */
export function externalHttpUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  return url.toString();
}

/** Пустить ли переход внутри окна: только точный origin локального сервера. */
export function isAllowedNavigation(raw: string, allowedOrigin: string): boolean {
  const external = externalHttpUrl(raw);
  if (!external) return false;
  try {
    return new URL(external).origin === new URL(allowedOrigin).origin;
  } catch {
    return false;
  }
}
