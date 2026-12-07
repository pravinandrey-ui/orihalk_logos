import { vi } from 'vitest';

/**
 * Тишина для `[genreAliases] Неизвестный жанр` там, где неизвестный жанр —
 * суть кейса: свой жанр пользователя, свободный текст в миграции, ярлык из CSV.
 *
 * Почему не флаг в самом `canonicalizeGenre`: «неизвестный жанр остаётся как есть
 * **и** пишет предупреждение» — правило домена, а не тестовый шум. Глобально
 * глушить его нельзя: тогда настоящая утечка жанра из каталога снова станет
 * невидимой. Поэтому предупреждение выключает конкретный файл — в `beforeEach`,
 * ровно на свои кейсы.
 *
 * Восстанавливать не нужно: `src/test/setup.ts` вызывает `vi.restoreAllMocks()`
 * после каждого кейса. Проверить сам факт предупреждения можно вернувшимся
 * шпионом (`expect(silenceGenreWarnings()).toHaveBeenCalled()`).
 *
 * Прочий ожидаемый шум (`console.error` и `console.warn` не про жанры) глушит
 * `silenceConsole()` из `src/test/silenceConsole.ts`.
 */
export function silenceGenreWarnings() {
  return vi.spyOn(console, 'warn').mockImplementation(() => {});
}
