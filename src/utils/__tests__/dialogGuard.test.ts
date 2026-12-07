import { describe, it, expect, vi } from 'vitest';
import { DIALOG_GUARD_ATTR, guardOutsideDismiss, isInsideDialogGuard } from '../dialogGuard';

/** Цель события с поддельным `closest` — так тест живёт без DOM. */
function targetInside(guard = false): EventTarget {
  const closest = vi.fn((selector: string) =>
    guard && selector === `[${DIALOG_GUARD_ATTR}]` ? ({} as Element) : null
  );
  return { closest } as unknown as EventTarget;
}

describe('isInsideDialogGuard', () => {
  it('видит слой-исключение по атрибуту', () => {
    expect(isInsideDialogGuard(targetInside(true))).toBe(true);
  });

  it('обычный элемент снаружи — не исключение', () => {
    expect(isInsideDialogGuard(targetInside(false))).toBe(false);
  });

  it('null и цель без `closest` (node) не падают', () => {
    expect(isInsideDialogGuard(null)).toBe(false);
    expect(isInsideDialogGuard({} as EventTarget)).toBe(false);
  });
});

describe('guardOutsideDismiss', () => {
  it('гасит событие из охраняемого слоя и не зовёт пользовательский обработчик', () => {
    const handler = vi.fn();
    const guard = guardOutsideDismiss(handler);
    const event = { target: targetInside(true), preventDefault: vi.fn() };

    guard(event);

    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(handler).not.toHaveBeenCalled();
  });

  it('пропускает событие снаружи как есть', () => {
    const handler = vi.fn();
    const guard = guardOutsideDismiss(handler);
    const event = { target: targetInside(false), preventDefault: vi.fn() };

    guard(event);

    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(handler).toHaveBeenCalledWith(event);
  });

  it('работает без пользовательского обработчика', () => {
    const event = { target: targetInside(true), preventDefault: vi.fn() };
    expect(() => guardOutsideDismiss()(event)).not.toThrow();
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it('терпит событие без `preventDefault`', () => {
    const event = { target: targetInside(true) };
    expect(() => guardOutsideDismiss()(event)).not.toThrow();
  });
});
