// icon-allow-file: вердикты «Хорошо»/«Плохо» и «Заметка» законно повторяются
// дважды — в чипсе выбора и в шапке поля «Почему так?»: это одно состояние, а не
// два разных смысла, и второй глиф здесь только раздвоил бы язык интерфейса.
import React, { useEffect, useRef, useState } from 'react';
import { BAD, CLOSE, GOOD, NOTES } from '../icons/semantics';
import { cn } from '@/lib/utils';
import { STYLE_NOTE_MAX, type StyleVerdict } from '../../types/styleFeedback';
import { AutoTextarea } from '../ui/auto-textarea';

type Stage = 'chips' | StyleVerdict | 'note';

interface StyleMarkToolbarProps {
  /** Дословный выделенный текст: он станет цитатой метки (обрезка — на записи). */
  quote: string;
  /**
   * `floating` — панель над выделением (rich-режим, есть `Range.getBoundingClientRect`);
   * `docked` — те же кнопки закреплены в правом нижнем углу рамки текста
   * (режим авторской разметки: у `textarea` прямоугольника выделения нет).
   */
  variant: 'floating' | 'docked';
  /** Смещение внутри рамки текста для `floating`, px. */
  offset?: { top: number; left: number };
  onMark: (verdict: StyleVerdict, note: string) => void;
  onNote: (text: string) => void;
  onClose: () => void;
}

const CHIP_CLASS =
  'flex items-center gap-1 rounded-full px-2.5 py-1.5 text-2xs font-semibold transition-colors';

/**
 * Подписи поля по вердикту. Один вопрос «Почему так?» с плейсхолдером «что
 * именно сработало» при вердикте «Плохо» просил похвалить плохой фрагмент —
 * заголовок поля теперь следует за вердиктом.
 */
const FIELD_COPY: Record<StyleVerdict | 'note', { title: string; placeholder: string }> = {
  good: { title: 'Почему так?', placeholder: 'Что сработало' },
  bad: { title: 'Почему так?', placeholder: 'Что не так и как исправить' },
  note: { title: 'Заметка к фрагменту', placeholder: 'Что поправить во фрагменте' },
};

/**
 * Компактная панель метки стиля. Не модал: слой `z-30`, ничего не блокирует и в
 * диалоги не лезет. Место разное (над выделением или в углу рамки), кнопки и
 * поведение — одни и те же.
 *
 * Сценарий: `Хорошо`/`Плохо` → поле «Почему так?» (`Enter` — сохранить, `Esc` —
 * сохранить без комментария). `Заметка` → то же поле без вердикта (`Enter` —
 * сохранить, `Esc` — закрыть без записи).
 */
export const StyleMarkToolbar: React.FC<StyleMarkToolbarProps> = ({
  quote,
  variant,
  offset,
  onMark,
  onNote,
  onClose,
}) => {
  const [stage, setStage] = useState<Stage>('chips');
  const [draft, setDraft] = useState('');
  // Цитата в панели: две строки, по клику — полностью (`max-h-24` + скролл).
  const [quoteOpen, setQuoteOpen] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (stage === 'chips') return;
    inputRef.current?.focus();
  }, [stage]);

  const commitMark = (verdict: StyleVerdict) => {
    onMark(verdict, draft);
    setDraft('');
    setStage('chips');
  };

  const commitNote = () => {
    onNote(draft);
    setDraft('');
    setStage('chips');
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // `Shift+Enter` — перенос строки: комментарий может быть длиннее одной строки.
    if (event.key === 'Enter' && event.shiftKey) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (stage === 'note') {
        if (draft.trim()) commitNote();
        else onClose();
        return;
      }
      commitMark(stage as StyleVerdict);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      if (stage === 'note') onClose();
      else commitMark(stage as StyleVerdict);
    }
  };

  const copy = FIELD_COPY[stage === 'note' ? 'note' : (stage as StyleVerdict)];

  return (
    <div
      data-style-toolbar
      data-testid="style-mark-toolbar"
      style={
        variant === 'floating' && offset
          ? { top: offset.top, left: offset.left }
          : undefined
      }
      className={cn(
        'absolute z-30 flex max-w-[min(22rem,calc(100%-1rem))] flex-col gap-1.5 rounded-2xl border border-zinc-200/90 bg-white/95 p-1.5 shadow-lg backdrop-blur dark:border-zinc-700/90 dark:bg-zinc-900/95',
        variant === 'floating' ? '-translate-x-1/2' : 'bottom-2 right-2'
      )}
    >
      {stage === 'chips' ? (
        <div className="flex items-center gap-1">
          {/* `onMouseDown` гасит перенос фокуса: в rich-режиме выделение остаётся
              подсвеченным, пока автор выбирает вердикт, — это второй ориентир
              «что именно я отметил». */}
          <button
            type="button"
            onMouseDown={event => event.preventDefault()}
            onClick={() => setStage('good')}
            className={cn(CHIP_CLASS, 'text-success hover:bg-success/10')}
          >
            <GOOD className="h-3.5 w-3.5" />
            Хорошо
          </button>
          <button
            type="button"
            onMouseDown={event => event.preventDefault()}
            onClick={() => setStage('bad')}
            className={cn(CHIP_CLASS, 'text-danger hover:bg-danger/10')}
          >
            <BAD className="h-3.5 w-3.5" />
            Плохо
          </button>
          <button
            type="button"
            onMouseDown={event => event.preventDefault()}
            onClick={() => setStage('note')}
            className={cn(CHIP_CLASS, 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800')}
          >
            <NOTES className="h-3.5 w-3.5" />
            Заметка
          </button>
          <button
            type="button"
            onMouseDown={event => event.preventDefault()}
            onClick={onClose}
            aria-label="Закрыть панель меток"
            className="ml-0.5 rounded-full p-1.5 text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            <CLOSE className="h-3 w-3" />
          </button>
        </div>
      ) : (
        <div className="space-y-1 px-1 pb-1 pt-0.5">
          <div className="flex items-center gap-1.5">
            <span
              className={cn(
                'inline-flex h-5 w-5 items-center justify-center rounded-full',
                stage === 'good' && 'bg-success/10 text-success',
                stage === 'bad' && 'bg-danger/10 text-danger',
                stage === 'note' && 'bg-zinc-100 text-muted-foreground dark:bg-zinc-800'
              )}
            >
              {stage === 'good' ? (
                <GOOD className="h-3 w-3" />
              ) : stage === 'bad' ? (
                <BAD className="h-3 w-3" />
              ) : (
                <NOTES className="h-3 w-3" />
              )}
            </span>
            <span className="text-2xs font-semibold text-zinc-700 dark:text-zinc-200">
              {copy.title}
            </span>
          </div>
          {/* Цитата — отдельная строка: раньше выделенный текст жил только в
              `title`, то есть виден был исключительно по наведению. Запись всё
              равно обрезает цитату до 400 символов, поэтому показываем начало. */}
          {quote.trim() ? (
            <button
              type="button"
              onMouseDown={event => event.preventDefault()}
              onClick={() => setQuoteOpen(open => !open)}
              data-testid="style-mark-quote"
              aria-label={quoteOpen ? 'Свернуть цитату' : 'Показать цитату полностью'}
              className={cn(
                'block w-full text-left font-serif text-2xs italic leading-relaxed text-zinc-600 transition-colors hover:text-primary dark:text-zinc-300',
                quoteOpen ? 'max-h-24 overflow-y-auto scrollbar-soft' : 'line-clamp-2'
              )}
            >
              «{quote}»
            </button>
          ) : null}
          <AutoTextarea
            ref={inputRef}
            value={draft}
            onValueChange={setDraft}
            maxLength={STYLE_NOTE_MAX}
            onKeyDown={handleKeyDown}
            rows={2}
            maxRows={6}
            data-testid="style-mark-comment"
            placeholder={copy.placeholder}
            className="w-full rounded-xl border border-zinc-200 bg-white px-2.5 py-1.5 text-xs leading-relaxed text-zinc-800 outline-none placeholder:text-zinc-400 focus:border-primary/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
          <p className="text-2xs leading-snug text-muted-foreground">
            {stage === 'note'
              ? 'Enter — сохранить · Shift+Enter — перенос · Esc — отмена'
              : 'Enter — сохранить · Shift+Enter — перенос · Esc — без комментария'}
          </p>
        </div>
      )}
    </div>
  );
};
