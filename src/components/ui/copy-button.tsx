import React from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from './button';
import { cn } from '@/lib/utils';
import { useCopyFeedback } from '../../hooks/useCopyFeedback';

export interface CopyButtonProps {
  /** Текст, который уходит в буфер. */
  text?: string;
  /** Своё действие записи (копирование ответа в текстовое поле и т.п.). */
  onCopy?: () => void | Promise<boolean>;
  /** Подпись в покое: «Скопировать» → «Скопировать промпт». */
  label?: string;
  /** Подпись после успеха. По умолчанию «Скопировано». */
  copiedLabel?: string;
  /** Места нет — только иконка; доступное имя тогда обязательно. */
  iconOnly?: boolean;
  variant?: 'outline' | 'ghost' | 'secondary' | 'default';
  /**
   * Полное доступное имя иконки-кнопки: подпись «Скопировать …» — инвариант
   * «иконка-кнопка без текста несёт `aria-label`».
   */
  ariaLabel?: string;
  /** `data-testid` кнопки: на нём держатся e2e. */
  testId?: string;
  className?: string;
  disabled?: boolean;
}

/**
 * Единственная кнопка копирования приложения.
 *
 * Один вид на все места: `outline` + иконка `Copy` → `Check`, подпись
 * «Скопировать» → «Скопировано» на 2 секунды, высота 32px, радиус `rounded-xl`.
 * Ошибка записи в буфер — общий тост из `hooks/useCopyFeedback`, поэтому
 * формулировка «выделите текст вручную» не расползается по файлам.
 */
export const CopyButton: React.FC<CopyButtonProps> = ({
  text,
  onCopy,
  label = 'Скопировать',
  copiedLabel = 'Скопировано',
  iconOnly = false,
  variant = 'outline',
  ariaLabel,
  testId,
  className,
  disabled = false,
}) => {
  const { copied, copy } = useCopyFeedback();
  const accessibleName = ariaLabel ?? label;

  return (
    <Button
      type="button"
      variant={variant}
      size={iconOnly ? 'icon-sm' : 'sm'}
      onClick={() => void copy(text, onCopy)}
      disabled={disabled}
      data-testid={testId}
      aria-label={iconOnly ? accessibleName : undefined}
      title={iconOnly ? accessibleName : undefined}
      className={cn('h-8 rounded-xl text-2xs', iconOnly ? 'w-8' : 'gap-1.5', className)}
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {iconOnly ? null : copied ? copiedLabel : label}
    </Button>
  );
};
