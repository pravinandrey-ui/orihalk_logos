/**
 * Одна обратная связь на все копировальные кнопки: «скопировано» на 2 секунды
 * и общий тост ошибки.
 *
 * Зачем хук, а не состояние в каждом компоненте: раньше «скопировано» жило в
 * двадцати местах своей копией, со своим таймером и своей формулировкой сбоя.
 * Теперь текст ошибки — из `data/errorMessages.ts`, а таймер один.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { copyTextToClipboard } from '../utils/clipboard';
import { showError } from '../utils/toast';
import { COPY_ERROR_MESSAGE } from '../data/errorMessages';

interface CopyFeedback {
  /** «Скопировано»: гаснет само через 2 секунды. */
  copied: boolean;
  /**
   * Скопировать текст или выполнить своё действие записи в буфер.
   * `onCopy` возвращает `false`, если записать не удалось.
   */
  copy: (text?: string, onCopy?: () => void | Promise<boolean>) => Promise<boolean>;
}

export function useCopyFeedback(): CopyFeedback {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    []
  );

  const copy = useCallback(async (text?: string, onCopy?: () => void | Promise<boolean>) => {
    const ok = onCopy ? (await onCopy()) !== false : text ? await copyTextToClipboard(text) : false;
    if (!ok) {
      showError(COPY_ERROR_MESSAGE);
      return false;
    }
    setCopied(true);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 2000);
    return true;
  }, []);

  return { copied, copy };
}
