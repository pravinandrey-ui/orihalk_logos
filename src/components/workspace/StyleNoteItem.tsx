import React, { useEffect, useRef, useState } from 'react';
import { ARROW_UP_RIGHT, BAD, GOOD, NOTES, REMOVE } from '../icons/semantics';
import { cn } from '@/lib/utils';

interface StyleNoteItemProps {
  /** Вердикт метки или заметка без вердикта. */
  variant: 'good' | 'bad' | 'note';
  quote?: string;
  note?: string;
  /** Пункт уже перенесён в стиль книги (`promotedAt`). */
  promoted?: boolean;
  /** Клик по цитате: подсветить и прокрутить фрагмент в тексте главы. */
  onQuoteClick?: () => void;
  /** «В стиль книги»: откроет диалог правил с формулировкой этого пункта. */
  onPromote?: () => void;
  onRemove: () => void;
  /**
   * Подпись происхождения пункта: у замечаний импорта — «из разбора рукописи».
   * Авторские метки и заметки подписи не несут — это норма, а не «неизвестно
   * откуда».
   */
  badge?: string;
  /** Свой `data-testid` карточки: группу импорта надо отличать от авторской. */
  testId?: string;
}

/**
 * Вердикт — отдельный глиф, а не крестик: раньше `X` значил в одной карточке и
 * «плохо», и «удалить отметку», то есть один знак нёс два смысла вплотную.
 */
const TONE = {
  good: { icon: GOOD, badge: 'bg-success/10 text-success', accent: 'border-l-success' },
  bad: { icon: BAD, badge: 'bg-danger/10 text-danger', accent: 'border-l-danger' },
  note: {
    icon: NOTES,
    badge: 'bg-zinc-100 text-muted-foreground dark:bg-zinc-800 dark:text-zinc-300',
    accent: 'border-l-primary',
  },
} as const;

/**
 * Карточка метки или заметки в секции «Стиль главы».
 *
 * Цитата — не текст для переноса в стиль книги, а вход в главу: клик подсвечивает
 * и прокручивает фрагмент. Перенос в правила требует формулировки, поэтому кнопка
 * «В стиль книги» открывает диалог подтверждения, а не пишет цитату.
 */
export const StyleNoteItem: React.FC<StyleNoteItemProps> = ({
  variant,
  quote,
  note,
  promoted,
  onQuoteClick,
  onPromote,
  onRemove,
  badge,
  testId,
}) => {
  const { icon: Icon, badge: badgeClass, accent } = TONE[variant];
  // Длинная заметка в две строки обрезалась без возможности прочитать её целиком.
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const noteRef = useRef<HTMLParagraphElement | null>(null);

  useEffect(() => {
    // Меряем только свёрнутое состояние: у развёрнутого переполнения нет по
    // определению, и кнопка «Свернуть» исчезла бы вместе с ним.
    if (expanded) return;
    const node = noteRef.current;
    if (!node) return;
    setOverflowing(node.scrollHeight - node.clientHeight > 1);
  }, [note, expanded]);

  return (
    // Второй уровень рамок в секции убран: метка читается смысловой строкой с
    // акцентной полосой слева. `border` по кругу внутри `CollapsibleSection` был
    // «коробкой в коробке», где обе рамки означают одно и то же.
    <div
      data-testid={testId ?? 'style-note-item'}
      className={cn(
        'group rounded-lg border-l-4 bg-zinc-50 p-2.5 transition-colors dark:bg-zinc-800/40',
        accent
      )}
    >
      <div className="flex items-start gap-2">
        <span className={cn('mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full', badgeClass)}>
          <Icon className="h-3 w-3" />
        </span>

        <div className="min-w-0 flex-1 space-y-1">
          {quote ? (
            <button
              type="button"
              onClick={onQuoteClick}
              title="Показать фрагмент в тексте"
              className="block w-full text-left font-serif text-2xs italic leading-relaxed text-zinc-600 line-clamp-2 hover:text-primary dark:text-zinc-300"
            >
              «{quote}»
            </button>
          ) : null}
          {badge ? (
            <span className="inline-block rounded-full bg-zinc-100 px-1.5 py-0.5 text-2xs font-semibold text-muted-foreground dark:bg-zinc-800 dark:text-zinc-300">
              {badge}
            </span>
          ) : null}
          {note ? (
            <>
              <p
                ref={noteRef}
                // Подсказка с полным текстом — для тех же двух строк, что видны.
                title={note}
                data-testid="style-note-text"
                className={cn(
                  'break-words text-2xs leading-relaxed text-muted-foreground [overflow-wrap:anywhere]',
                  !expanded && 'line-clamp-2'
                )}
              >
                {note}
              </p>
              {overflowing ? (
                <button
                  type="button"
                  onClick={() => setExpanded(value => !value)}
                  data-testid="style-note-expand"
                  className="text-2xs font-semibold text-primary transition-colors hover:underline"
                >
                  {expanded ? 'Свернуть' : 'Показать полностью'}
                </button>
              ) : null}
            </>
          ) : null}
          {promoted ? (
            <span className="inline-block rounded-full bg-primary/10 px-1.5 py-0.5 text-2xs font-semibold text-primary dark:bg-primary/15">
              в стиле книги
            </span>
          ) : null}
        </div>

        <button
          type="button"
          onClick={onRemove}
          aria-label="Удалить отметку"
          className="shrink-0 rounded-lg p-1 text-zinc-300 transition-colors hover:bg-zinc-100 hover:text-danger dark:hover:bg-zinc-800"
        >
          <REMOVE className="h-3 w-3" />
        </button>
      </div>

      {!promoted && onPromote ? (
        <button
          type="button"
          onClick={onPromote}
          className="mt-1.5 flex w-full items-center justify-center gap-1 rounded-lg bg-white/70 py-1 text-2xs font-medium text-muted-foreground transition-colors hover:text-primary dark:bg-zinc-900/50 dark:text-zinc-400"
        >
          <ARROW_UP_RIGHT className="h-3 w-3" /> В стиль книги
        </button>
      ) : null}
    </div>
  );
};
