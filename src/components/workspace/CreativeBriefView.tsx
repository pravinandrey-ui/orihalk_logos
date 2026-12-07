import React, { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  BRIEF_COMPONENT_LABELS,
  CreativeBrief,
  recognizedBriefGroups,
} from '../../types/creativeBrief';

export type CreativeBriefTone = 'card' | 'violet';

interface CreativeBriefViewProps {
  brief: CreativeBrief;
  className?: string;
  /** Оформление под светлую карточку или под фиолетовый баннер. */
  tone?: CreativeBriefTone;
  /** Дополнительный блок под компонентами (например, «Создано из брифа: …»). */
  footnote?: React.ReactNode;
  /** Кнопки действий (Изменить/Скопировать). */
  actions?: React.ReactNode;
  /** Начальное состояние свёртки. */
  defaultExpanded?: boolean;
}

const TONE_STYLES: Record<CreativeBriefTone, { label: string; text: string; toggle: string }> = {
  card: {
    label: 'text-zinc-700 dark:text-zinc-200',
    text: 'text-muted-foreground dark:text-muted-foreground',
    toggle: 'text-primary hover:text-primary/80',
  },
  violet: {
    label: 'text-primary dark:text-primary',
    text: 'text-primary/90 dark:text-primary/90',
    toggle: 'text-primary hover:text-primary dark:text-primary dark:hover:text-primary',
  },
};

/**
 * Read-only превью разобранного брифа: свёрнутый список компонентов на 2 строки
 * (`line-clamp-2`) с кнопкой «Показать полностью (7 разделов)». Повторный разбор
 * здесь недоступен — бриф фиксируется после разбора, вернуть ввод можно «Изменить».
 */
export const CreativeBriefView: React.FC<CreativeBriefViewProps> = ({
  brief,
  className,
  tone = 'card',
  footnote,
  actions,
  defaultExpanded = false,
}) => {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const groups = recognizedBriefGroups(brief);
  const styles = TONE_STYLES[tone];

  return (
    <div className={cn('space-y-2', className)}>
      {groups.length === 0 ? (
        <p className={cn('text-2xs leading-relaxed', styles.text)}>
          Распознанных компонентов нет.
        </p>
      ) : expanded ? (
        <ul className="space-y-1.5">
          {groups.map(group => (
            <li
              key={group.label}
              className="break-words text-2xs leading-relaxed [overflow-wrap:anywhere]"
            >
              <span className={cn('font-semibold', styles.label)}>{group.label}: </span>
              <span className={styles.text}>{group.items.join('; ')}</span>
            </li>
          ))}
        </ul>
      ) : (
        <div className={cn('line-clamp-2 break-words text-2xs leading-relaxed', styles.text)}>
          {groups.map(group => (
            <span key={group.label} className="mr-3 inline">
              <span className={cn('font-semibold', styles.label)}>{group.label}: </span>
              {group.items.join('; ')}
            </span>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        {groups.length > 0 && (
          <button
            type="button"
            onClick={() => setExpanded(prev => !prev)}
            className={cn(
              'inline-flex items-center gap-1 rounded-lg text-2xs font-medium transition-colors',
              styles.toggle
            )}
          >
            {expanded ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
            {expanded
              ? 'Свернуть'
              : `Показать полностью (${BRIEF_COMPONENT_LABELS.length} разделов)`}
          </button>
        )}
        {actions}
      </div>

      {footnote}
    </div>
  );
};
