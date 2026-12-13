import { useEffect, useSyncExternalStore } from 'react';

/**
 * Присутствие лёгких оверлеев: dropdown, select, popover.
 *
 * `WebContentsView` встроенного чата всегда выше renderer, поэтому меню,
 * открытое поверх панели чата, физически не может быть нарисовано над ним.
 * Диалоги уже скрывают view через `dialogPresence`; здесь тот же язык для
 * попапов: пока открыт хотя бы один, панель чата просит main скрыть нативный
 * view, а сама остаётся в раскладке.
 *
 * Tooltip намеренно не регистрируется: он живёт миллисекунды и мигал бы чатом
 * на каждом наведении. Модалки и листы считает `dialogPresence`.
 */
let openCount = 0;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** Отметить попап открытым; возвращает идемпотентную функцию закрытия. */
export function registerOverlayOpen(): () => void {
  openCount += 1;
  emit();
  let closed = false;
  return () => {
    if (closed) return;
    closed = true;
    openCount = Math.max(0, openCount - 1);
    emit();
  };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): boolean {
  return openCount > 0;
}

function getServerSnapshot(): boolean {
  return false;
}

/** Открыт ли сейчас dropdown/select/popover. */
export function useOverlayPresence(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** Регистрация на время жизни компонента-содержимого попапа. */
export function useOverlayPresenceRegistration(): void {
  useEffect(() => registerOverlayOpen(), []);
}
