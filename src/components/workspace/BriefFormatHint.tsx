import React from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { BRIEF_SECTIONS } from '../../types/creativeBrief';
import { buildBriefFillTemplate, type BriefFillContext } from '../../utils/briefTemplate';
import { CopyButton } from '../ui/copy-button';

interface BriefFormatHintProps {
  /** Заголовок блока. По умолчанию — «Как оформить ответ». */
  title?: string;
  /** Раскрыть блок сразу. */
  defaultOpen?: boolean;
  /**
   * Книга, под которую копируется шаблон. В открытой книге — она сама, в
   * мастере — черновик из состояния шага. Без контекста шаблон остаётся
   * нейтральным (только метки).
   */
  context?: BriefFillContext;
  className?: string;
}

/** Метки одним перечислением: «КОНФЛИКТ, АРКА, …». */
const MARKER_LIST = BRIEF_SECTIONS.map(section => section.marker.replace(/^#+\s*/, '')).join(', ');

/**
 * Свёрнутая справка «как оформить ответ» — две строки вместо списка семи разделов
 * с подсказками и `<pre>` с тем же скелетом.
 *
 * Первая строка называет формат (какие метки ищет разборщик), вторая даёт
 * действие: «Скопировать шаблон» из общего `CopyButton`. Сам шаблон — в
 * `buildBriefFillTemplate`: инструкция для ИИ плюс пустой скелет, поэтому
 * скопированный промпт можно вставить в чат как есть.
 */
export const BriefFormatHint: React.FC<BriefFormatHintProps> = ({
  title = 'Как оформить ответ',
  defaultOpen = false,
  context,
  className,
}) => {
  const template = buildBriefFillTemplate(context);

  return (
    <details
      open={defaultOpen}
      className={cn(
        'group rounded-2xl border border-zinc-200/80 bg-zinc-50/60 dark:border-zinc-800 dark:bg-zinc-900/40',
        className
      )}
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 text-2xs font-semibold text-zinc-700 marker:hidden [&::-webkit-details-marker]:hidden dark:text-zinc-200">
        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-primary transition-transform group-open:rotate-90" />
        {title}
        <span className="ml-auto shrink-0 text-2xs font-normal text-muted-foreground">
          {BRIEF_SECTIONS.length} меток
        </span>
      </summary>

      <div className="space-y-2 border-t border-zinc-200/80 px-3 py-2.5 dark:border-zinc-800">
        <p className="text-2xs leading-snug text-muted-foreground dark:text-muted-foreground">
          Ответ — {BRIEF_SECTIONS.length} блоков: {MARKER_LIST}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <CopyButton
            text={template}
            label="Скопировать шаблон"
            testId="brief-template-copy"
          />
          <span className="text-2xs leading-snug text-muted-foreground">
            Порядок блоков не важен — ищутся метки.
          </span>
        </div>
      </div>
    </details>
  );
};
