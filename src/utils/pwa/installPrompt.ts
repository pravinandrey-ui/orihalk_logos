/**
 * Установка приложения из браузера (`beforeinstallprompt`).
 *
 * Событие приходит **один раз и рано**, до того как отрисуется «О приложении».
 * Поэтому перехват ставится на старте (`main.tsx`), а карточка лишь спрашивает
 * готовое: иначе кнопка «Установить приложение» появлялась бы через раз — в
 * зависимости от того, успел ли смонтироваться React.
 *
 * Если события нет (Safari, Firefox, уже установленное приложение), честно
 * показываем подсказку по платформе, а не неработающую кнопку.
 */

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

type Listener = () => void;

let deferred: BeforeInstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<Listener>();

function notify(): void {
  for (const listener of [...listeners]) listener();
}

/** Подписка карточки на изменение доступности установки. */
export function subscribeInstallPrompt(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Ставит перехватчики. Идемпотентно: повторный вызов ничего не дублирует. */
export function initInstallPrompt(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', event => {
    // Своё окно установки: без `preventDefault` Chrome показывает мини-баннер,
    // а наша кнопка теряет смысл.
    event.preventDefault();
    deferred = event as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    installed = true;
    notify();
  });
}

/** Приложение запущено как установленное (`display-mode: standalone`). */
export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.matchMedia?.('(display-mode: standalone)').matches === true;
  } catch {
    return false;
  }
}

/** Доступно ли системное окно установки прямо сейчас. */
export function canPromptInstall(): boolean {
  return deferred !== null;
}

/**
 * Открывает системное окно установки.
 * @returns `accepted` / `dismissed` — выбор пользователя, `unavailable` — окна нет.
 */
export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const event = deferred;
  if (!event) return 'unavailable';
  deferred = null;
  notify();
  await event.prompt();
  const choice = await event.userChoice;
  if (choice.outcome === 'accepted') installed = true;
  notify();
  return choice.outcome;
}

/** Установлено ли приложение в этой сессии (флаг `appinstalled`). */
export function justInstalled(): boolean {
  return installed;
}
