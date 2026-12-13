import { describe, expect, it } from 'vitest';
import { isGlobalHotkeyBlocked } from '../globalHotkeys';

/**
 * Правило «глобальный хоткей не работает поверх диалога».
 *
 * Проверяется хранилище и чистые признаки: событие после обработчика модала
 * (`defaultPrevented`), зарегистрированный диалог и диалог, который уже есть в
 * DOM, но ещё не успел зарегистрироваться эффектом.
 */
describe('isGlobalHotkeyBlocked', () => {
  const noDialog = { openDialogs: 0, dialogElement: false };

  it('пропускает хоткей, когда поверх страницы ничего нет', () => {
    expect(isGlobalHotkeyBlocked({ defaultPrevented: false }, noDialog)).toBe(false);
  });

  it('уважает defaultPrevented: клавишу уже принял диалог или поле', () => {
    expect(isGlobalHotkeyBlocked({ defaultPrevented: true }, noDialog)).toBe(true);
  });

  it('не пропускает хоткей поверх зарегистрированного модала', () => {
    expect(
      isGlobalHotkeyBlocked({ defaultPrevented: false }, { openDialogs: 1, dialogElement: false })
    ).toBe(true);
  });

  it('видит диалог в DOM, даже если реестр ещё пуст', () => {
    expect(
      isGlobalHotkeyBlocked({ defaultPrevented: false }, { openDialogs: 0, dialogElement: true })
    ).toBe(true);
  });
});
