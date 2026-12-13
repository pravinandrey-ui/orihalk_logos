/**
 * Реестр «флашеров» отложенного сохранения.
 *
 * Редактор главы пишет текст с debounce (600 мс). Перед запуском агентов нужно
 * принудительно записать отложенный ввод, иначе проверки (например, свежесть
 * Библии) сработают по устаревшему тексту. В любой момент активен один редактор,
 * поэтому храним единственную ссылку на функцию.
 */
type ContentFlusher = () => void;

let activeFlusher: ContentFlusher | null = null;

export function registerContentFlusher(fn: ContentFlusher | null): void {
  activeFlusher = fn;
}

/** Принудительно применяет отложенные правки редактора (если редактор открыт). */
export function flushPendingContent(): void {
  try {
    activeFlusher?.();
  } catch {
    /* игнорируем: флаш не должен ломать запуск агента */
  }
}
