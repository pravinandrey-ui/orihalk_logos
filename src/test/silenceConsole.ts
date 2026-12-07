import { vi } from 'vitest';

/**
 * Тишина для **ожидаемого** шума в stderr: `console.error` из `reportError`,
 * `console.warn` из «Primary provider failed» (`runner/call.ts`), «Сжатие Библии»
 * (`compactEntities`) и 502-логов прокси (`networkErrorResponse`).
 *
 * Правило: глушим только тот сбой, который тест намеренно вызывает. Глобального
 * глушения нет — пропавшая строка в stderr означала бы, что настоящая регрессия
 * стала невидимой. Если сам факт сигнала — предмет кейса, проверяйте вернувшийся
 * шпион (`expect(warn).toHaveBeenCalled()`).
 *
 * Восстанавливать не нужно: `src/test/setup.ts` вызывает `vi.restoreAllMocks()`
 * после каждого кейса. Для жанрового предупреждения есть отдельный хелпер —
 * `src/test/silenceGenreWarnings.ts`.
 */
export function silenceConsole() {
  return {
    warn: vi.spyOn(console, 'warn').mockImplementation(() => {}),
    error: vi.spyOn(console, 'error').mockImplementation(() => {}),
  };
}
