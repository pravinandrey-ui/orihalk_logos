import { getOpenDialogCount } from './dialogPresence';

/** Минимум события, который нужен правилу: DOM-событие и его подмена в тесте. */
export interface HotkeyEventLike {
  defaultPrevented: boolean;
}

/** Что известно про слои поверх страницы: счётчик реестра и сам DOM. */
export interface HotkeyContext {
  /** Сколько модалов зарегистрировано (`utils/dialogPresence`). */
  openDialogs?: number;
  /** Есть ли в DOM открытый `role="dialog"`/`role="alertdialog"`. */
  dialogElement?: boolean;
}

/**
 * Открытый диалог в DOM. Закрывающийся (`data-state="closed"`) исключён: он ещё
 * висит на время exit-анимации, но клавиши уже не перехватывает. Без этого
 * Ctrl+K сразу после закрытия палитры молча игнорировался бы до конца анимации.
 */
const OPEN_DIALOG_SELECTOR =
  '[role="dialog"]:not([data-state="closed"]), [role="alertdialog"]:not([data-state="closed"])';

/**
 * Должен ли глобальный хоткей (Ctrl/Cmd+K, Ctrl/Cmd+F, Esc в фокусе) сработать.
 *
 * Глобальные сокращения не действуют поверх модала: у диалога свои клавиши
 * (Esc закрывает его), а панель, открытая «за ним», осталась бы невидимой и
 * перехватила бы фокус. `defaultPrevented` уважается первым: обработчик
 * диалога или поля уже принял клавишу, и второй смысл ей давать нельзя.
 *
 * В браузере источник правды — DOM: `role="dialog"` есть у всех Radix-модалов
 * (`DialogContent`, `SheetContent`, `MobileSheet`, палитра), и он же различает
 * «открыт» и «закрывается». Реестр `dialogPresence` остаётся для сред без DOM
 * (юнит-тесты, серверная разметка), где проверять больше нечего.
 */
export function isGlobalHotkeyBlocked(
  event: HotkeyEventLike,
  context: HotkeyContext = {}
): boolean {
  if (event.defaultPrevented) return true;
  if (context.dialogElement !== undefined) {
    return context.dialogElement || (context.openDialogs ?? 0) > 0;
  }
  if (typeof document !== 'undefined') {
    return Boolean(document.querySelector(OPEN_DIALOG_SELECTOR));
  }
  return (context.openDialogs ?? getOpenDialogCount()) > 0;
}
