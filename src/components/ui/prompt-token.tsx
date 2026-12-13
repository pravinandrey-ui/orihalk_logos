import * as React from 'react';

import { cn } from '@/lib/utils';

/**
 * Чип переменной промпта — `{{chapterWords}}`, `{{variables}}`, …
 *
 * Один вид для **всех** токенов: системные плейсхолдеры агента и «книжные»
 * величины (объём, число глав) — это один и тот же объект, поэтому и цвет один:
 * нейтральный моно-чип `zinc-100` / `zinc-700`. Фиолетовые пилюли читались как
 * «нажми меня, это действие», хотя это просто имя переменной.
 *
 * С `onClick` рендерится кнопкой (вставка в позицию курсора), без него —
 * `span` (показ токена в тексте/предпросмотре).
 */
const TOKEN_CLASS =
  'inline-flex max-w-full items-center truncate rounded-md border border-zinc-200 bg-zinc-100 px-1.5 py-0.5 font-mono text-xs text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200';

const INTERACTIVE_CLASS =
  'transition-colors hover:border-zinc-300 hover:bg-zinc-50 dark:hover:border-zinc-600 dark:hover:bg-zinc-700/60';

export interface PromptTokenProps {
  /** Текст токена вместе со скобками: `{{chapterWords}}`. */
  token: string;
  /** Подсказка (`title`): что подставится. */
  title?: string;
  /** Клик по чипу — вставка токена; без обработчика чип неинтерактивен. */
  onClick?: () => void;
  className?: string;
  'data-testid'?: string;
}

export const PromptToken: React.FC<PromptTokenProps> = ({
  token,
  title,
  onClick,
  className,
  'data-testid': testId,
}) => {
  if (!onClick) {
    return (
      <span data-testid={testId} title={title} className={cn(TOKEN_CLASS, className)}>
        {token}
      </span>
    );
  }

  return (
    <button
      type="button"
      title={title}
      data-testid={testId}
      onClick={onClick}
      className={cn(TOKEN_CLASS, INTERACTIVE_CLASS, 'cursor-pointer', className)}
    >
      {token}
    </button>
  );
};
