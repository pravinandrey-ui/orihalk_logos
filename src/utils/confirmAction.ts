/**
 * Мини-шина подтверждений по образцу `utils/commandBus.ts`.
 *
 * Зачем: разрушающие действия разбросаны по десятку файлов, и нативный
 * `confirm()` — единственный способ спросить «точно?» без пропсов и без роста
 * файлов. Но он рисует системный диалог, который не подчиняется ни стилю, ни
 * слоям интерфейса (`docs/DESIGN_SYSTEM.md`).
 *
 * Решение: `askConfirm()` возвращает промис, единственный слушатель —
 * `ui/ConfirmDialogHost` (смонтирован в `pages/Index.tsx`). Вызов в месте
 * действия читается одной строкой:
 *
 * ```ts
 * if (!(await askConfirm({ title: 'Удалить главу?', danger: true }))) return;
 * ```
 *
 * Второй запрос поверх первого невозможен: диалог один, поэтому недозакрытый
 * предыдущий резолвится `false` — иначе его вызывающий код ждал бы вечно.
 */

export interface ConfirmRequest {
  /** Заголовок-вопрос: «Удалить главу „Глава 3“?». */
  title: string;
  /** Пояснение под заголовком: что именно произойдёт. */
  description?: string;
  /** Подпись подтверждающей кнопки («Удалить», «Сбросить»). */
  confirmLabel?: string;
  /** Подпись отказа; по умолчанию «Отмена». */
  cancelLabel?: string;
  /** Разрушающее действие — красная кнопка подтверждения. */
  danger?: boolean;
}

type ConfirmHandler = (request: ConfirmRequest) => void;

interface PendingConfirm {
  request: ConfirmRequest;
  resolve: (value: boolean) => void;
}

let pending: PendingConfirm | null = null;
const listeners = new Set<ConfirmHandler>();

/**
 * Спросить подтверждение. Без смонтированного хоста (unit-тесты, сторонние
 * входы) ответ — «нет»: молчаливое «да» недопустимо для разрушающего действия.
 */
export function askConfirm(request: ConfirmRequest): Promise<boolean> {
  pending?.resolve(false);
  pending = null;

  if (listeners.size === 0) return Promise.resolve(false);

  return new Promise<boolean>(resolve => {
    pending = { request, resolve };
    for (const listener of [...listeners]) listener(request);
  });
}

/** Ответ пользователя: закрыть диалог и разрешить ожидающий промис. */
export function resolveConfirm(value: boolean): void {
  const current = pending;
  if (!current) return;
  pending = null;
  current.resolve(value);
}

/**
 * Подписаться на запросы подтверждения. Подписчик, пришедший позже открытого
 * запроса, сразу получает его — как очередь в `subscribeAppCommands`.
 */
export function subscribeConfirm(handler: ConfirmHandler): () => void {
  listeners.add(handler);
  if (pending) handler(pending.request);

  return () => {
    listeners.delete(handler);
  };
}
