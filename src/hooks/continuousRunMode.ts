/**
 * Режим прогона и автозапуск после мастера настройки.
 *
 * Вынесено из `useContinuousGeneration`, чтобы хук оставался циклом по главам:
 * этим значениям не нужен ни стор, ни прогон — их читают мастер и рабочая зона.
 */

/** Статичный контур или зависимая цепочка (план N из итога N-1). */
export type GenerationMode = 'static' | 'dependent';

/** Одноразовый флаг: запрос на автозапуск после создания книги в мастере настройки. */
let autoStartRequested = false;

export function requestContinuousAutoStart(): void {
  autoStartRequested = true;
}

export function consumeContinuousAutoStart(): boolean {
  if (!autoStartRequested) return false;
  autoStartRequested = false;
  return true;
}
