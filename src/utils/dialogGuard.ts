/**
 * Охрана открытого модала от «верхних» слоёв интерфейса.
 *
 * Radix закрывает модальный `Dialog`, когда `DismissableLayer` получает клик или
 * фокус вне своего портала. Плашка «Генерация ИИ» (`ApiActivityOverlay`,
 * z=60) и тосты живут выше диалогов (z=50) и по определению находятся «снаружи»
 * — поэтому клик по «Прервать» или «Открыть журнал» уничтожал диалог вместе с его
 * локальным состоянием (результат адаптации промптов, вставленный ответ внешнего
 * этапа, план сценария).
 *
 * Решение централизованное: `DialogContent`/`SheetContent` оборачивают свой
 * `onInteractOutside` в `guardOutsideDismiss`, а верхние слои помечают свой корень
 * атрибутом `data-dialog-guard`. Клик по такому слою гасится, клик по подложке
 * диалога и `Escape` продолжают закрывать модал как раньше.
 *
 * Radix вызывает `onInteractOutside` после `onPointerDownOutside`/`onFocusOutside`
 * и отменяет закрытие при `defaultPrevented` — одного обработчика достаточно и
 * для мыши, и для фокуса.
 */

/** Атрибут-исключение: слой с ним не считается «кликом снаружи» для диалогов. */
export const DIALOG_GUARD_ATTR = 'data-dialog-guard';

/** Селектор для `closest` — единственное место, где имя атрибута склеивается. */
const DIALOG_GUARD_SELECTOR = `[${DIALOG_GUARD_ATTR}]`;

/**
 * Цель события лежит внутри охраняемого слоя. Работает и в браузере, и в
 * node-окружении unit-тестов: у `EventTarget` может не быть `closest`.
 */
export function isInsideDialogGuard(target: EventTarget | null): boolean {
  if (!target) return false;
  const element = target as { closest?: (selector: string) => Element | null };
  if (typeof element.closest !== 'function') return false;
  return !!element.closest(DIALOG_GUARD_SELECTOR);
}

/**
 * Композиция пользовательского `onInteractOutside` с охраной: событие из
 * охраняемого слоя отменяется и до обработчика не доходит, остальное — как было.
 */
export function guardOutsideDismiss<
  E extends { target: EventTarget | null; preventDefault?: () => void },
>(handler?: (event: E) => void): (event: E) => void {
  return event => {
    if (isInsideDialogGuard(event.target)) {
      event.preventDefault?.();
      return;
    }
    handler?.(event);
  };
}
