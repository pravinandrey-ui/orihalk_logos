import { useCallback, useRef, useState } from 'react';
import { toUserMessage } from '../utils/appError';
import { reportError } from '../utils/errorReporter';

/**
 * Обёртка для асинхронных действий UI (кнопки, эффекты, загрузка документов).
 *
 * Зачем: `void somePromise()` не ловит отказ — ошибка уходит в
 * `unhandledrejection` и раньше просто исчезала. Хук приводит все такие вызовы
 * к одному контракту:
 *
 *  - ошибка **всегда** попадает в журнал (`reportError`),
 *  - показывается либо тостом, либо инлайном (`inline: true` — в диалогах),
 *  - двойной клик не запускает действие дважды (`pending`),
 *  - `pending` можно повесить на `disabled` кнопки.
 *
 * Пример:
 *   const load = useAsyncAction({ scope: 'projects.select-book' });
 *   onClick={() => load.run(() => selectBook(id))}
 *   <Button disabled={load.pending}>…
 */
interface AsyncActionOptions {
  /** Метка места для журнала ошибок: `projects.select-book`, `workspace.actualize`. */
  scope: string;
  /** `true` — ошибка в состояние (`error`), без тоста. Для диалогов. */
  inline?: boolean;
  /** Свой обработчик ошибки (например, `setError` диалога). */
  onError?: (message: string, error: unknown) => void;
  /** Текст, если из ошибки не удалось извлечь сообщение. */
  fallbackMessage?: string;
}

interface AsyncAction {
  run: <T>(task: () => Promise<T> | T) => Promise<T | undefined>;
  pending: boolean;
  error: string | null;
  reset: () => void;
}

export function useAsyncAction(options: AsyncActionOptions): AsyncAction {
  const { scope, inline = false, onError, fallbackMessage } = options;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const run = useCallback(
    async <T,>(task: () => Promise<T> | T): Promise<T | undefined> => {
      if (inFlight.current) return undefined;
      inFlight.current = true;
      setPending(true);
      if (inline) setError(null);
      try {
        return await task();
      } catch (caught) {
        const message = toUserMessage(caught, fallbackMessage);
        if (inline) setError(message);
        onError?.(message, caught);
        reportError(caught, scope, { silent: inline || Boolean(onError) });
        return undefined;
      } finally {
        inFlight.current = false;
        setPending(false);
      }
    },
    [scope, inline, onError, fallbackMessage]
  );

  const reset = useCallback(() => setError(null), []);

  return { run, pending, error, reset };
}
