import { describe, it, expect } from 'vitest';
import {
  getOpenDialogCount,
  registerDialogOpen,
  useDialogPresence,
} from '../dialogPresence';

/**
 * Счётчик присутствия модалов.
 *
 * Плавающие элементы (плашка генерации) прячутся, пока открыт хоть один диалог,
 * поэтому счётчик обязан быть точным: иначе модал снова перекрыт, либо плашка
 * исчезает навсегда после первого закрытого диалога.
 *
 * `useDialogPresence` — тонкая обёртка `useSyncExternalStore`; здесь проверяется
 * хранилище: переходы 0 → 1 → 0 и идемпотентность закрытия.
 */
describe('dialogPresence', () => {
  it('считает открытые модалы и возвращается к нулю', () => {
    expect(getOpenDialogCount()).toBe(0);

    const closeFirst = registerDialogOpen();
    expect(getOpenDialogCount()).toBe(1);

    const closeSecond = registerDialogOpen();
    expect(getOpenDialogCount()).toBe(2);

    closeFirst();
    expect(getOpenDialogCount()).toBe(1);

    closeSecond();
    expect(getOpenDialogCount()).toBe(0);
  });

  it('повторное закрытие не уводит счётчик в минус', () => {
    const close = registerDialogOpen();
    close();
    close();
    close();

    expect(getOpenDialogCount()).toBe(0);
  });

  it('экспортирует хук присутствия как функцию', () => {
    expect(typeof useDialogPresence).toBe('function');
  });
});
