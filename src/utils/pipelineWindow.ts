/**
 * Видимое окно пайплайна.
 *
 * Чипсы этапов в верхней строке рабочей зоны ограничены окном «предыдущий —
 * текущий — следующий». Всё, что за окном, не пропадает: полный список этапов
 * открывает пиктограмма «▾» справа — счётчиков «…N» в строке нет, поэтому
 * функция возвращает только видимые шаги.
 *
 * Логика вынесена в чистую функцию: у неё нет ни DOM, ни React, поэтому она
 * закреплена юнит-тестами, а компонент занимается только разметкой.
 */

interface StepWindowEntry<T> {
  step: T;
  /** Индекс шага в исходном списке. */
  index: number;
}

interface StepWindow<T> {
  /** Шаги внутри окна, по порядку исходного списка. */
  visible: StepWindowEntry<T>[];
}

/**
 * Окно вокруг текущего шага: `currentIndex ± radius`, крайние шаги — сколько
 * есть. Индекс вне диапазона прижимается к границам, пустой список даёт пустое
 * окно (компонент тогда ничего не рисует).
 */
export function resolveStepWindow<T>(
  steps: readonly T[],
  currentIndex: number,
  radius = 1
): StepWindow<T> {
  const total = steps.length;
  if (total === 0) return { visible: [] };

  const safeRadius = Math.max(0, Math.floor(radius));
  const index = Math.min(Math.max(0, Math.trunc(currentIndex) || 0), total - 1);
  const start = Math.max(0, index - safeRadius);
  const end = Math.min(total - 1, index + safeRadius);

  const visible: StepWindowEntry<T>[] = [];
  for (let i = start; i <= end; i += 1) visible.push({ step: steps[i], index: i });

  return { visible };
}
