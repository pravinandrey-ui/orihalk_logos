/**
 * Единый компонент заметки — вместо цветных плашек.
 *
 * Правило интерфейса: предупреждение — это **карточка с тоном**, а не заливка
 * `warning/10` на весь блок. Заливка спорит с акцентом (`primary`) и на светлой
 * теме читается как ошибка, даже когда это просто заметка. Здесь тонов ровно
 * три, и они различаются **левой полосой 2px и иконкой**, а текст и фон остаются
 * обычными (`zinc-700` / `white`, тёмная тема — `zinc-300` / `zinc-900`),
 * поэтому контраст не зависит от палитры темы.
 *
 * Ошибки сюда не переезжают: у них свой слой показа — инлайн в диалоге и тост в
 * фоне (`docs/ERRORS.md`), тон `problem` — для ошибки внутри карточки,
 * которая уже видна на экране.
 */
import React from 'react';
import { AlertTriangle, Info, OctagonAlert } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Тон заметки: нейтральная заметка, нехватка данных, ошибка на месте. */
export type NoteTone = 'note' | 'attention' | 'problem';

const TONE: Record<
  NoteTone,
  { bar: string; text: string; Icon: typeof Info }
> = {
  note: { bar: 'border-l-primary/70', text: 'text-primary', Icon: Info },
  attention: { bar: 'border-l-warning', text: 'text-warning', Icon: AlertTriangle },
  problem: { bar: 'border-l-danger', text: 'text-danger', Icon: OctagonAlert },
};

export interface NoteProps {
  tone?: NoteTone;
  /** Заголовок-строка заметки (необязателен). */
  title?: React.ReactNode;
  /** Своя иконка вместо иконки тона. */
  icon?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  testId?: string;
}

/** Карточка-заметка: тонкая левая полоса тона, иконка в тоне, обычный текст. */
export const Note: React.FC<NoteProps> = ({
  tone = 'note',
  title,
  icon,
  children,
  className,
  testId,
}) => {
  const meta = TONE[tone];
  const Icon = meta.Icon;
  return (
    <div
      data-testid={testId}
      data-tone={tone}
      className={cn(
        'flex items-start gap-2.5 rounded-2xl border border-l-2 border-zinc-200/80 bg-white p-3 text-2xs leading-relaxed text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300',
        meta.bar,
        className
      )}
    >
      <span className={cn('mt-px shrink-0', meta.text)} aria-hidden>
        {icon ?? <Icon className="h-3.5 w-3.5" />}
      </span>
      <div className="min-w-0 space-y-1">
        {title && (
          <div className={cn('text-2xs font-semibold', meta.text)}>{title}</div>
        )}
        {children}
      </div>
    </div>
  );
};

export interface NoteListProps {
  tone?: NoteTone;
  /** Заголовок-строка: «Не распознано в замысле», «Замечания». */
  title: React.ReactNode;
  items: React.ReactNode[];
  /** Хвост-пояснение мелким текстом. */
  hint?: React.ReactNode;
  /** Свернуть список под заголовок (раскрытие по клику). */
  collapsible?: boolean;
  className?: string;
  testId?: string;
}

/**
 * Заметка со списком: подписи чипами и одна строка пояснения.
 *
 * Сворачиваемый вариант — нативный `<details>`: заголовок остаётся строкой
 * («Замечания · 3»), а список раскрывается без состояния в родителе.
 */
export const NoteList: React.FC<NoteListProps> = ({
  tone = 'attention',
  title,
  items,
  hint,
  collapsible = false,
  className,
  testId,
}) => {
  const body = (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        {items.map((item, index) => (
          <span
            key={index}
            className="rounded-lg border border-zinc-200/80 bg-zinc-50 px-1.5 py-0.5 text-2xs text-zinc-700 dark:border-zinc-800 dark:bg-zinc-800/60 dark:text-zinc-200"
          >
            {item}
          </span>
        ))}
        {hint && <span className="text-2xs text-muted-foreground dark:text-zinc-400">{hint}</span>}
      </div>
    </>
  );

  if (!collapsible) {
    return (
      <Note tone={tone} title={title} className={className} testId={testId}>
        {body}
      </Note>
    );
  }

  const meta = TONE[tone];
  return (
    <details
      data-testid={testId}
      data-tone={tone}
      className={cn(
        'group rounded-2xl border border-l-2 border-zinc-200/80 bg-white p-3 text-2xs leading-relaxed text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300',
        meta.bar,
        className
      )}
    >
      <summary className={cn('cursor-pointer font-semibold', meta.text)}>
        {title} · {items.length}
      </summary>
      <div className="mt-1.5 space-y-1">{body}</div>
    </details>
  );
};
