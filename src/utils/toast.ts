import { toast } from "sonner";

export const showSuccess = (message: string) => {
  toast.success(message);
};

export const showError = (message: string) => {
  toast.error(message);
};

/**
 * Нейтральный фон-тост: что-то не применилось или требует внимания, но ошибки
 * нет. Тон не пугает и не требует действия — например, «Мир: 3 записи не
 * применены — нет цитаты в тексте главы».
 */
export const showInfo = (message: string) => {
  toast(message);
};

/**
 * Тост с одной кнопкой-действием (например, «Открыть» диалог внешнего чата).
 *
 * `cancel` — вторая, «отказная» кнопка: у порога бюджета это «Остановить».
 * Без `cancelLabel`/`onCancel` поведение прежнее — одна кнопка.
 */
export const showActionToast = (
  message: string,
  options: {
    actionLabel: string;
    onAction: () => void;
    description?: string;
    cancelLabel?: string;
    onCancel?: () => void;
  }
) => {
  toast(message, {
    description: options.description,
    action: { label: options.actionLabel, onClick: options.onAction },
    // Тост с решением не должен исчезать через дефолтные 4 с: автор может
    // читать текст главы и пропустить момент. Держим дольше и даём «✕», чтобы
    // можно было закрыть осознанно.
    duration: 10000,
    closeButton: true,
    ...(options.cancelLabel && options.onCancel
      ? { cancel: { label: options.cancelLabel, onClick: options.onCancel } }
      : {}),
  });
};
