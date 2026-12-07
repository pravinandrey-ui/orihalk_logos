import React, { useCallback, useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';

/**
 * Растущее поле ввода: 2 строки при открытии, до `maxRows` — дальше скролл.
 *
 * Нужно там, где пользователь пишет **комментарий**, а не заголовок: одна строка
 * обрезала текст («не видно весь комментарий метки»). `Enter` при этом остаётся
 * «сохранить», а перенос строки — `Shift+Enter`: раскладку задают потребители.
 */
export interface AutoTextareaProps
  extends Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange' | 'rows' | 'value'> {
  value: string;
  onValueChange: (value: string) => void;
  /** Сколько строк видно при открытии. */
  rows?: number;
  /** Предел роста: дальше поле скроллится. */
  maxRows?: number;
}

export const AutoTextarea = React.forwardRef<HTMLTextAreaElement, AutoTextareaProps>(
  ({ value, onValueChange, rows = 2, maxRows = 6, className, ...rest }, forwardedRef) => {
    const innerRef = useRef<HTMLTextAreaElement | null>(null);

    const setRefs = useCallback(
      (node: HTMLTextAreaElement | null) => {
        innerRef.current = node;
        if (typeof forwardedRef === 'function') forwardedRef(node);
        else if (forwardedRef) forwardedRef.current = node;
      },
      [forwardedRef]
    );

    /** Высота по содержимому, но не выше `maxRows` строк. */
    useEffect(() => {
      const node = innerRef.current;
      if (!node) return;
      const styles = window.getComputedStyle(node);
      const lineHeight = Number.parseFloat(styles.lineHeight) || 18;
      const borders =
        (Number.parseFloat(styles.borderTopWidth) || 0) +
        (Number.parseFloat(styles.borderBottomWidth) || 0);
      const padding =
        (Number.parseFloat(styles.paddingTop) || 0) +
        (Number.parseFloat(styles.paddingBottom) || 0);
      const max = lineHeight * maxRows + padding + borders;
      node.style.height = 'auto';
      const next = Math.min(node.scrollHeight + borders, max);
      node.style.height = `${next}px`;
      node.style.overflowY = node.scrollHeight + borders > max ? 'auto' : 'hidden';
    }, [value, maxRows]);

    return (
      <textarea
        {...rest}
        ref={setRefs}
        rows={rows}
        value={value}
        onChange={event => onValueChange(event.target.value)}
        className={cn('resize-none', className)}
      />
    );
  }
);

AutoTextarea.displayName = 'AutoTextarea';
