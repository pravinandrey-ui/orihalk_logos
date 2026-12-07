/**
 * Счётчик id вместо `generateId()`: id в тестах должны быть предсказуемы.
 *
 * `generateId()` строится на `Math.random()` и `Date.now()`, поэтому по нему
 * нельзя ни искать в ассертах, ни убирать за собой в `afterEach`. Счётчик даёт
 * `book-1`, `chapter-2`, … — стабильные значения от запуска к запуску.
 */
let sequence = 0;

export function nextId(prefix: string): string {
  sequence += 1;
  return `${prefix}-${sequence}`;
}

/** Между файлами и кейсами: сбрасывается в `setupStateful` (для стабильных ассертов). */
export function resetFactoryIds(): void {
  sequence = 0;
}
