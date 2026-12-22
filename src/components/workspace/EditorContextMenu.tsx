// icon-allow-file: «Хорошо»/«Плохо»/«Заметка» повторяются в меню и в форме метки — один смысл, а не разные действия
import React, { useEffect, useRef, useState } from 'react';
import type { EditorMarkId } from '../../utils/editorMarkup';
import { STYLE_NOTE_MAX, type StyleVerdict } from '../../types/styleFeedback';
import { AutoTextarea } from '../ui/auto-textarea';
import { BAD, GOOD, NOTES } from '../icons/semantics';
import { cn } from '@/lib/utils';

interface EditorContextMenuProps {
  x: number;
  y: number;
  selectedText: string;
  onClose: () => void;
  onFormat: (mark: EditorMarkId) => void;
  onSplitChapter: () => void;
  onStartScene: () => void;
  onNewChapter: () => void;
  onAddNote?: (selectedText: string) => void;
  onInsertImage?: () => void;
  onEpigraph?: () => void;
  onSelectAll?: () => void;
  /** Показывать ИИ-заметки и вердикты стиля (скрыты в упрощённом режиме). */
  showAi?: boolean;
  /** Метка «Хорошо/Плохо» для ИИ-ревизии. */
  onMarkStyle?: (verdict: StyleVerdict, note: string) => void;
  /** Заметка для ИИ (отдельно от авторской заметки). */
  onAddAiNote?: (text: string) => void;
}

const ITEM =
  'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-45 dark:hover:bg-zinc-800';
const HINT = 'ml-auto shrink-0 pl-2 text-2xs tabular-nums text-muted-foreground';
const SECTION =
  'px-2 pb-0.5 pt-1.5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground';
const AI_CHIP =
  'flex flex-1 items-center justify-center gap-1 rounded-lg border border-zinc-200 px-1.5 py-1.5 text-2xs font-semibold transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800';

const FIELD_COPY: Record<StyleVerdict | 'note', { title: string; placeholder: string }> = {
  good: { title: 'Почему так?', placeholder: 'Что сработало' },
  bad: { title: 'Почему так?', placeholder: 'Что не так и как исправить' },
  note: { title: 'Заметка для ИИ', placeholder: 'Что поправить во фрагменте' },
};

/**
 * Контекстное меню редактора по правой кнопке мыши.
 *
 * Повторяет верхнюю панель офисного редактора: начертание, абзац и разметка,
 * вставки, заметка — плюс структурные действия над главой. Меню одно на оба
 * режима (стили и разметка), поэтому правый клик остаётся полноценным способом
 * правки без похода к верхней панели.
 *
 * Обычная заметка автора и заметка/метка для ИИ разведены по разделам: первая
 * идёт в панель «Заметки» (`reviewComments`), вторая — в слой `styleFeedback`,
 * который скрыт в упрощённом режиме.
 */
export const EditorContextMenu: React.FC<EditorContextMenuProps> = ({
  x,
  y,
  selectedText,
  onClose,
  onFormat,
  onSplitChapter,
  onStartScene,
  onNewChapter,
  onAddNote,
  onInsertImage,
  onEpigraph,
  onSelectAll,
  showAi = false,
  onMarkStyle,
  onAddAiNote,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const [aiStage, setAiStage] = useState<StyleVerdict | 'note' | null>(null);
  const [draft, setDraft] = useState('');
  const [quoteOpen, setQuoteOpen] = useState(false);
  const hasSelection = selectedText.trim().length > 0;
  const aiAvailable = showAi && hasSelection && Boolean(onMarkStyle && onAddAiNote);

  useEffect(() => {
    const close = (event: Event) => {
      if (event.type === 'pointerdown' && ref.current?.contains(event.target as Node)) return;
      onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);

  useEffect(() => {
    if (aiStage) inputRef.current?.focus();
  }, [aiStage]);

  const commitMark = (verdict: StyleVerdict) => {
    onMarkStyle?.(verdict, draft);
    setDraft('');
    setAiStage(null);
  };

  const commitNote = () => {
    const text = draft.trim();
    if (!text) return;
    onAddAiNote?.(text);
    setDraft('');
    setAiStage(null);
  };

  const handleFieldKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && event.shiftKey) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (aiStage === 'note') commitNote();
      else if (aiStage) commitMark(aiStage);
    }
  };

  const keepSelection = (event: React.MouseEvent) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('textarea, input')) return;
    event.preventDefault();
  };

  // Меню не вылезает за правый/нижний край окна; по высоте само прокручивается.
  const left = Math.min(x, typeof window !== 'undefined' ? window.innerWidth - 290 : x);
  const top = Math.min(y, typeof window !== 'undefined' ? window.innerHeight - 420 : y);
  const copy = aiStage ? FIELD_COPY[aiStage] : null;

  return (
    <div
      ref={ref}
      role="menu"
      data-testid="editor-context-menu"
      onMouseDown={keepSelection}
      style={{ left: Math.max(8, left), top: Math.max(8, top) }}
      className="fixed z-50 max-h-[min(80vh,32rem)] w-64 overflow-y-auto rounded-xl border border-zinc-200 bg-popover p-1.5 shadow-lg scrollbar-soft dark:border-zinc-700"
    >
      {aiStage ? (
        <div className="space-y-1.5 p-1" data-testid="style-mark-editor">
          <div className="flex items-center gap-1.5">
            <span
              className={cn(
                'inline-flex h-5 w-5 items-center justify-center rounded-full',
                aiStage === 'good' && 'bg-success/10 text-success',
                aiStage === 'bad' && 'bg-danger/10 text-danger',
                aiStage === 'note' && 'bg-zinc-100 text-muted-foreground dark:bg-zinc-800'
              )}
            >
              {aiStage === 'good' ? (
                <GOOD className="h-3 w-3" />
              ) : aiStage === 'bad' ? (
                <BAD className="h-3 w-3" />
              ) : (
                <NOTES className="h-3 w-3" />
              )}
            </span>
            <span className="text-2xs font-semibold text-zinc-700 dark:text-zinc-200">
              {copy?.title}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setQuoteOpen(open => !open)}
            data-testid="style-mark-quote"
            aria-label={quoteOpen ? 'Свернуть цитату' : 'Показать цитату полностью'}
            className={cn(
              'block w-full text-left font-serif text-2xs italic leading-relaxed text-zinc-600 transition-colors hover:text-primary dark:text-zinc-300',
              quoteOpen ? 'max-h-24 overflow-y-auto scrollbar-soft' : 'line-clamp-2'
            )}
          >
            «{selectedText.trim()}»
          </button>
          <AutoTextarea
            ref={inputRef}
            value={draft}
            onValueChange={setDraft}
            maxLength={STYLE_NOTE_MAX}
            onKeyDown={handleFieldKeyDown}
            rows={2}
            maxRows={6}
            data-testid="style-mark-comment"
            placeholder={copy?.placeholder}
            className="w-full rounded-xl border border-zinc-200 bg-white px-2.5 py-1.5 text-xs leading-relaxed text-zinc-800 outline-none placeholder:text-zinc-400 focus:border-primary/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
          <div className="flex gap-1.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                if (aiStage === 'note') commitNote();
                else commitMark(aiStage);
              }}
              disabled={aiStage === 'note' && !draft.trim()}
              className={cn(ITEM, 'flex-1 justify-center bg-primary/10 font-semibold text-primary disabled:opacity-45')}
            >
              Сохранить
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setDraft('');
                setAiStage(null);
                onClose();
              }}
              className={cn(ITEM, 'flex-1 justify-center')}
            >
              Отмена
            </button>
          </div>
          <p className="text-2xs leading-snug text-muted-foreground">
            Enter — сохранить · Shift+Enter — перенос · Esc — закрыть
          </p>
        </div>
      ) : (
        <>
          {hasSelection && (
            <div className="mx-1 mb-1 line-clamp-2 rounded-lg bg-zinc-50 px-2 py-1.5 font-serif text-2xs italic leading-snug text-muted-foreground dark:bg-zinc-800/60">
              «{selectedText.trim()}»
            </div>
          )}

          {(onAddNote || aiAvailable) && (
            <>
              <div className={SECTION}>Заметки</div>
              {onAddNote && (
                <button
                  type="button"
                  role="menuitem"
                  className={ITEM}
                  onClick={() => onAddNote(selectedText)}
                >
                  <NOTES className="h-3.5 w-3.5 shrink-0 text-primary" />
                  Добавить заметку
                </button>
              )}
              {aiAvailable && (
                <div className="px-1 pb-1" data-testid="editor-context-ai">
                  <div className="px-1 pb-1 pt-1 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Для ИИ
                  </div>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => setAiStage('good')}
                      className={cn(AI_CHIP, 'text-success hover:text-success')}
                    >
                      <GOOD className="h-3 w-3" />
                      Хорошо
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => setAiStage('bad')}
                      className={cn(AI_CHIP, 'text-danger hover:text-danger')}
                    >
                      <BAD className="h-3 w-3" />
                      Плохо
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => setAiStage('note')}
                      className={cn(AI_CHIP, 'text-zinc-600 dark:text-zinc-300')}
                    >
                      <NOTES className="h-3 w-3" />
                      Заметка
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          <div className="my-1 h-px bg-border" />
          <div className={SECTION}>Начертание</div>
          <button type="button" role="menuitem" className={ITEM} onClick={() => onFormat('bold')}>
            Полужирный <span className={HINT}>Ctrl+B</span>
          </button>
          <button type="button" role="menuitem" className={ITEM} onClick={() => onFormat('italic')}>
            Курсив <span className={HINT}>Ctrl+I</span>
          </button>
          <button type="button" role="menuitem" className={ITEM} onClick={() => onFormat('underline')}>
            Подчёркивание <span className={HINT}>Ctrl+U</span>
          </button>

          <div className="my-1 h-px bg-border" />
          <div className={SECTION}>Абзац и разметка</div>
          <button type="button" role="menuitem" className={ITEM} onClick={() => onFormat('quote')}>
            Цитата <span className={HINT}>Ctrl+Shift+Q</span>
          </button>
          <button type="button" role="menuitem" className={ITEM} onClick={() => onFormat('list')}>
            Список <span className={HINT}>Ctrl+Shift+L</span>
          </button>
          <button type="button" role="menuitem" className={ITEM} onClick={() => onFormat('system')}>
            Системное сообщение <span className={HINT}>Ctrl+Shift+S</span>
          </button>
          <button type="button" role="menuitem" className={ITEM} onClick={() => onFormat('scene')}>
            Разрыв сцены <span className={HINT}>Ctrl+Shift+D</span>
          </button>
          <button type="button" role="menuitem" className={ITEM} onClick={() => onFormat('footnote')}>
            {hasSelection ? 'Сделать сноской' : 'Добавить сноску'}
            <span className={HINT}>Ctrl+Shift+N</span>
          </button>

          {(onInsertImage || onEpigraph) && (
            <>
              <div className="my-1 h-px bg-border" />
              <div className={SECTION}>Вставка</div>
              {onInsertImage && (
                <button type="button" role="menuitem" className={ITEM} onClick={onInsertImage}>
                  Иллюстрация…
                </button>
              )}
              {onEpigraph && (
                <button type="button" role="menuitem" className={ITEM} onClick={onEpigraph}>
                  Эпиграф главы…
                </button>
              )}
            </>
          )}

          <div className="my-1 h-px bg-border" />
          <div className={SECTION}>Глава и сцены</div>
          <button
            type="button"
            role="menuitem"
            className={ITEM}
            disabled={!hasSelection}
            onClick={onStartScene}
          >
            Начать сцену здесь
          </button>
          <button
            type="button"
            role="menuitem"
            className={ITEM}
            disabled={!hasSelection}
            onClick={onSplitChapter}
          >
            Начать новую главу здесь
          </button>
          <button type="button" role="menuitem" className={ITEM} onClick={onNewChapter}>
            Новая глава в конце
          </button>

          {onSelectAll && (
            <>
              <div className="my-1 h-px bg-border" />
              <button type="button" role="menuitem" className={ITEM} onClick={onSelectAll}>
                Выделить всё <span className={HINT}>Ctrl+A</span>
              </button>
            </>
          )}

          {!hasSelection && (
            <p className="px-2 pb-1 pt-1.5 text-2xs leading-snug text-muted-foreground">
              Для границы главы или сцены сначала выделите текст.
            </p>
          )}
        </>
      )}
    </div>
  );
};
