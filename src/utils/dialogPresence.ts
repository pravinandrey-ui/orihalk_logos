import { useEffect, useSyncExternalStore } from 'react';

/**
 * Присутствие модалов: счётчик открытых `DialogContent` / `SheetContent`.
 *
 * Зачем отдельный модуль, а не проверка «открыт ли диалог» по месту: плавающие
 * элементы (плашка генерации, тосты, пилюли) не знают, кто именно открыт, — им
 * достаточно факта «поверх рабочей зоны сейчас модал». Ручные флаги по экранам
 * расходились: плашка генерации перекрывала открытый диалог, потому что
 * `onOpenApiStats` знал про один диалог из десяти.
 *
 * Регистрация — **не в обёртке** `DialogContent`/`SheetContent`, а маркером
 * внутри Radix-контента (`DialogPresenceMarker`). Разница принципиальная: у
 * Radix компонент-обёртка монтируется вместе с родителем, даже когда модал
 * закрыт (внутри он возвращает `null`), поэтому хук в обёртке считал «открытым»
 * каждый диалог, который вообще есть в дереве, — в рабочей зоне их 18, и плашка
 * активности API не показывалась никогда. Дети же `Primitive.Content`
 * рендерятся только при `open` (`Presence` внутри Radix), поэтому маркер в них
 * совпадает с фактическим показом.
 *
 * Состояние — модульное (не React-состояние): плашка и диалог живут в разных
 * поддеревьях, и поднимать счётчик в контекст значило бы протащить провайдер
 * через всё приложение ради одного булева значения.
 */

let openCount = 0;
/** Сколько открытых модалов явно разрешают встроенному чату остаться. */
let keepChatCount = 0;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/**
 * Отметить модал открытым. Возвращает функцию «закрыть» — идемпотентную:
 * повторный вызов не уводит счётчик в минус.
 */
export function registerDialogOpen(keepChatDock = false): () => void {
  openCount += 1;
  if (keepChatDock) keepChatCount += 1;
  emit();
  let closed = false;
  return () => {
    if (closed) return;
    closed = true;
    openCount = Math.max(0, openCount - 1);
    if (keepChatDock) keepChatCount = Math.max(0, keepChatCount - 1);
    emit();
  };
}

/** Сколько модалов открыто прямо сейчас (для тестов и разметки). */
export function getOpenDialogCount(): number {
  return openCount;
}

/** Открыт ли модал, который перекрывает встроенный чат. */
export function isChatDockSuppressed(): boolean {
  return openCount > keepChatCount;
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

function getChatSuppressedSnapshot(): boolean {
  return openCount > keepChatCount;
}

/** На сервере и в статической разметке модалов нет. */
function getServerSnapshot(): boolean {
  return false;
}

/** Открыт хотя бы один диалог или лист. */
export function useDialogPresence(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/**
 * Нужно ли скрыть встроенный чат: открыт хотя бы один модал, который не
 * помечен `keepChatDock`. Считает **все** Radix-диалоги, включая палитру команд,
 * а не только `ModalShell`.
 */
export function useChatDockSuppressed(): boolean {
  return useSyncExternalStore(subscribe, getChatSuppressedSnapshot, getServerSnapshot);
}

/**
 * Регистрация присутствия на время жизни компонента. Вызывается только из
 * `ui/dialog-presence-marker.tsx`, который рендерится внутри `Primitive.Content`.
 */
export function useDialogPresenceRegistration(keepChatDock = false): void {
  useEffect(() => registerDialogOpen(keepChatDock), [keepChatDock]);
}
