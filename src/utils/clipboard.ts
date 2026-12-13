/**
 * Надёжное копирование текста в буфер обмена.
 *
 * Сначала пробуем современный `navigator.clipboard.writeText` (он доступен
 * только в безопасном контексте и при наличии разрешения). Если он недоступен
 * или отклонён — используем легаси-фолбэк через скрытый `<textarea>` и
 * `document.execCommand('copy')`. Функция возвращает `true` только при явном
 * успехе, чтобы вызвавший код мог показать понятную подсказку о ручном копировании.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;

  const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
  if (clipboard?.writeText) {
    try {
      await clipboard.writeText(text);
      return true;
    } catch {
      // нет разрешения / небезопасный контекст — пробуем легаси-фолбэк ниже
    }
  }

  return legacyCopy(text);
}

/** Фолбэк через скрытый textarea + document.execCommand('copy'). */
function legacyCopy(text: string): boolean {
  if (typeof document === 'undefined' || !document.body) return false;

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);

  const selection = typeof document.getSelection === 'function' ? document.getSelection() : null;
  const previousRange = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;

  let ok: boolean;
  try {
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  } finally {
    document.body.removeChild(textarea);
    if (selection && previousRange) {
      selection.removeAllRanges();
      selection.addRange(previousRange);
    }
  }

  return ok;
}
