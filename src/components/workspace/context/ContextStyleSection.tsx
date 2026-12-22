import React, { useMemo, useState } from 'react';
import { ADD, AI_GENERATE, COLLAPSE, PROMPT, REVISION } from '../../icons/semantics';
import type { Book, Chapter } from '../../../types/book';
import { Button } from '../../ui/button';
import { AutoTextarea } from '../../ui/auto-textarea';
import { useBookStore } from '../../../stores/useBookStore';
import { newStyleNote, partitionFeedback } from '../../../stores/chapterStyleFeedback';
import { emitAppCommand } from '../../../utils/commandBus';
import { showSuccess } from '../../../utils/toast';
import { STYLE_NOTE_MAX, type ChapterStyleFeedback } from '../../../types/styleFeedback';
import { speaksForCurrentText } from '../../../utils/styleFeedback';
import { EmptyRow } from '../../ui/empty-row';
import { StyleNoteItem } from '../StyleNoteItem';
import { resolvePromptSetId } from '../../../data/workTypes';
import { PROMPT_SET_GROUPS, PROMPT_SET_LABELS } from '../../../agents/prompts/sets/types';
import { cn } from '@/lib/utils';

interface ContextStyleSectionProps {
  book: Book;
  chapter: Chapter;
}

/**
 * «Стиль главы (корректировки)» — метки «Хорошо/Плохо» и заметки, снятые с
 * этого текста. Секция идёт сразу после «Замысла из чата»: примеры уходят в
 * ревизию и редактуру этой главы (`utils/styleFeedback`), а в стиль книги — только
 * формулировкой через `StyleRulesDialog` (кнопка «В стиль книги»).
 *
 * Замечания живут в трёх группах, и это провенанс, а не фильтр интерфейса:
 *  - **к этому тексту** — цитата ещё в тексте, пункт уйдёт в следующий прогон и
 *    считается кнопкой «Переписать по замечаниям»;
 *  - **применено** — текст заменили ревизия или редактура, цитаты больше нет;
 *  - **устарело** — текст изменили мимо ревизии (ручная правка, прогон
 *    писателя): якорь потерян.
 *
 * Замечания никогда не исчезают молча: применённые и устаревшие свёрнуты, но
 * раскрываются, и их можно убрать руками.
 *
 * `id` секции — по-прежнему `style` (ключ хранения `contextSections` не
 * переименовываем).
 *
 * Сами действия живут в других местах и приходят командами шины: «Переписать по
 * замечаниям» запускает ревизора в рабочей зоне (`WritingWorkspace`), подсветка
 * цитаты — в редакторе (`ChapterEditor`). Так секция не тащит ни агентов, ни текст.
 */
export const ContextStyleSection: React.FC<ContextStyleSectionProps> = ({ book, chapter }) => {
  const updateChapterStyleFeedback = useBookStore(state => state.updateChapterStyleFeedback);

  const [draft, setDraft] = useState('');
  const [showApplied, setShowApplied] = useState(false);
  const [showOrphaned, setShowOrphaned] = useState(false);

  const groups = useMemo(() => partitionFeedback(chapter.styleFeedback), [chapter.styleFeedback]);
  const total =
    groups.actual.marks.length +
    groups.actual.notes.length +
    groups.applied.marks.length +
    groups.applied.notes.length +
    groups.orphaned.marks.length +
    groups.orphaned.notes.length;
  const actualCount = groups.actual.marks.length + groups.actual.notes.length;
  // Кнопка «Переписать по замечаниям» считает только то, что реально уйдёт в
  // промпт: перенесённые в стиль книги пункты (`promotedAt`) промпт не получает,
  // и раньше счётчик обещал больше, чем запуск.
  const rewritable =
    groups.actual.marks.filter(mark => mark.verdict === 'bad' && speaksForCurrentText(mark)).length +
    groups.actual.notes.filter(speaksForCurrentText).length;
  const promotedCount = [...groups.actual.marks, ...groups.actual.notes].filter(
    item => item.promotedAt !== undefined
  ).length;
  // Собирать правила можно только из актуальных замечаний: применённые и
  // устаревшие цитаты уже не про этот текст, и диалог их не берёт.
  const canBuildRules = actualCount > 0;
  // Замечания импорта — те же заметки, но с провенансом `origin: 'import'`.
  // Живут отдельной группой: автор должен видеть, что это разбор рукописи, а не
  // его собственные пометки. Счётчик ревизии при этом общий — новые кнопки не
  // появляются.
  const importNotes = groups.actual.notes.filter(note => note.origin === 'import');
  const authorNotes = groups.actual.notes.filter(note => note.origin !== 'import');

  /**
   * «Правила стиля» — всегда командой: сам диалог один и живёт в рабочей зоне
   * (`WorkspaceDialogs`). Секция только сообщает формулировку пункта, с которого
   * пришли, и не держит второй экземпляр модала (на телефоне панель в `Sheet`
   * размонтирована — локальный диалог открывался в никуда).
   */
  const openRules = (seedText?: string) => emitAppCommand({ type: 'open-style-rules', seedText });

  const addNote = () => {
    const text = draft.trim();
    if (!text) return;
    updateChapterStyleFeedback(chapter.id, current => ({
      ...current,
      notes: [...current.notes, newStyleNote(text)],
    }));
    setDraft('');
    showSuccess('Заметка для ИИ добавлена');
  };

  const removeMark = (id: string) =>
    updateChapterStyleFeedback(chapter.id, current => ({
      ...current,
      marks: current.marks.filter(mark => mark.id !== id),
    }));

  const removeNote = (id: string) =>
    updateChapterStyleFeedback(chapter.id, current => ({
      ...current,
      notes: current.notes.filter(note => note.id !== id),
    }));

  const focusQuote = (quote: string) => emitAppCommand({ type: 'focus-style-quote', quote });

  /**
   * Карточки одной группы. `stale` — не актуальные: у них нет кнопки «В стиль
   * книги» (переносить в правила потерянный якорь незачем), бейдж переноса
   * остаётся.
   */
  const renderCards = (feedback: ChapterStyleFeedback, stale = false) => (
    <>
      {[...feedback.marks]
        .sort((left, right) => (left.verdict === right.verdict ? 0 : left.verdict === 'good' ? -1 : 1))
        .map(mark => (
          <StyleNoteItem
            key={mark.id}
            variant={mark.verdict}
            quote={mark.quote}
            note={mark.note}
            promoted={!!mark.promotedAt}
            onQuoteClick={() => focusQuote(mark.quote)}
            // Формулировка штампа — «почему» у метки: цитата правилом не
            // становится. У метки без формулировки кнопки нет: она открыла бы
            // диалог правил с пустым «почему».
            onPromote={
              stale || !mark.note?.trim() ? undefined : () => openRules(mark.note?.trim() ?? '')
            }
            onRemove={() => removeMark(mark.id)}
          />
        ))}
      {feedback.notes.map(note => (
        <StyleNoteItem
          key={note.id}
          variant="note"
          quote={note.quote}
          note={note.text}
          promoted={!!note.promotedAt}
          onQuoteClick={note.quote ? () => focusQuote(note.quote!) : undefined}
          onPromote={stale ? undefined : () => openRules(note.text)}
          onRemove={() => removeNote(note.id)}
        />
      ))}
    </>
  );

  const renderGroup = (
    key: 'applied' | 'orphaned',
    label: string,
    count: number,
    open: boolean,
    setOpen: (value: boolean) => void
  ) => {
    if (count === 0) return null;
    return (
      <div className="space-y-1.5" data-testid={`context-style-${key}`}>
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          data-testid={`context-style-${key}-toggle`}
          className="flex w-full items-center justify-between gap-2 rounded-lg px-1 py-0.5 text-2xs font-semibold text-muted-foreground transition-colors hover:text-zinc-700 dark:hover:text-zinc-200"
        >
          <span>
            {label}: {count}
          </span>
          <COLLAPSE className={cn('h-3.5 w-3.5 transition-transform', !open && '-rotate-90')} />
        </button>
        {open ? (
          <div className="space-y-2 opacity-80">{renderCards(groups[key], true)}</div>
        ) : null}
      </div>
    );
  };

  // Жанровый набор показываем одной строкой: по нему видно, какими текстами
  // говорят писатель, контролёр канона и критик. Базовый не показываем — он
  // не несёт информации о книге.
  const bookPromptSet = resolvePromptSetId(book);
  const promptSetLabel =
    PROMPT_SET_GROUPS[bookPromptSet] === 'genre' ? PROMPT_SET_LABELS[bookPromptSet] : null;

  return (
    // Секция больше не сворачивается: справа открыт **один** раздел, и свёрнутая
    // шапка внутри него означала бы пустую панель. Заголовок — в шапке панели.
    <div className="space-y-2.5" data-testid="context-style-body">
      {total === 0 ? (
        // Без иконки: раздел уже назван в шапке, а третий `STYLE`-глиф подряд
        // (`Palette` в шапке, у набора промптов, у пустого состояния) читался
        // как украшение, а не как знак.
        <EmptyRow testId="context-style-empty">
          Выделите фрагмент в тексте, нажмите правой кнопкой мыши и выберите «Хорошо», «Плохо» или «Заметка для ИИ» — это уйдёт в ревизию
        </EmptyRow>
      ) : (
        <div className="space-y-2.5" data-testid="context-style-section">
          {actualCount > 0 ? (
            <div className="space-y-2.5" data-testid="context-style-actual">
              {/* Первая группа — отчёт аналитика: он пришёл вместе с книгой и
                  иначе не нашёл бы своего места в панели. */}
              {importNotes.length > 0 ? (
                <div className="space-y-1.5" data-testid="context-style-import-issues">
                  <p className="px-1 text-2xs font-semibold text-muted-foreground">
                    Замечания импорта: {importNotes.length} · из разбора рукописи
                  </p>
                  {importNotes.map(note => (
                    <StyleNoteItem
                      key={note.id}
                      testId="context-style-import-note"
                      variant="note"
                      badge="из разбора рукописи"
                      quote={note.quote}
                      note={note.text}
                      promoted={!!note.promotedAt}
                      onQuoteClick={note.quote ? () => focusQuote(note.quote!) : undefined}
                      // «В стиль книги» есть как у заметок: формулировку правила
                      // автор переносит сам, дословная цитата правилом не становится.
                      onPromote={() => openRules(note.text)}
                      onRemove={() => removeNote(note.id)}
                    />
                  ))}
                </div>
              ) : null}
              <div className="space-y-2">
                <p className="px-1 text-2xs font-semibold text-muted-foreground">
                  Заметки для ИИ к этому тексту: {actualCount}
                </p>
                {renderCards({ marks: groups.actual.marks, notes: authorNotes })}
              </div>
            </div>
          ) : null}
          {renderGroup(
            'applied',
            'Применено',
            groups.applied.marks.length + groups.applied.notes.length,
            showApplied,
            setShowApplied
          )}
          {renderGroup(
            'orphaned',
            'Устарело',
            groups.orphaned.marks.length + groups.orphaned.notes.length,
            showOrphaned,
            setShowOrphaned
          )}
        </div>
      )}

      {promptSetLabel && (
        <div
          data-testid="context-prompt-set"
          className="flex items-center gap-1.5 rounded-xl bg-zinc-50 px-2.5 py-1.5 text-2xs text-zinc-600 dark:bg-zinc-800/40 dark:text-zinc-300"
        >
          {/* Набор промптов — это шаблон, а не «магическая правка»: `PROMPT`
              (скобки шаблона), иначе рядом с CTA стояли две одинаковые палочки. */}
          <PROMPT className="h-3 w-3 shrink-0 text-primary" />
          <span className="truncate">
            Набор промптов:{' '}
            <strong className="font-semibold text-zinc-800 dark:text-zinc-100">
              {promptSetLabel}
            </strong>
          </span>
        </div>
      )}

      <div className="space-y-1.5">
        {/* Поле на всю ширину, кнопка — под ним: в колонке 250–344px пара
            «поле + кнопка в строку» отдавала тексту чуть больше половины. */}
        <AutoTextarea
          value={draft}
          onValueChange={setDraft}
          maxLength={STYLE_NOTE_MAX}
          onKeyDown={event => {
            // `Esc` — отмена ввода: черновик очищается, фокус снимается, в книгу
            // не пишется ничего. Событие не всплывает: в zen-режиме Esc выходит
            // из фокусировки, а пока поле активно, он отменяет только заметку.
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              setDraft('');
              event.currentTarget.blur();
              return;
            }
            // `Enter` — добавить, `Shift+Enter` — перенос: замечание бывает длинным.
            if (event.key === 'Enter' && event.shiftKey) return;
            if (event.key === 'Enter') {
              event.preventDefault();
              addNote();
            }
          }}
          rows={2}
          maxRows={6}
          data-testid="context-style-note-input"
          title="Enter — добавить, Shift+Enter — перенос строки, Esc — отменить"
          placeholder="Заметка для ИИ…"
          className="w-full rounded-xl border border-zinc-200 bg-white px-2.5 py-1.5 text-xs leading-relaxed text-zinc-800 outline-none placeholder:text-zinc-400 focus:border-primary/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        />
        <Button
          size="sm"
          variant="outline"
          onClick={addNote}
          disabled={!draft.trim()}
          className="h-8 w-full gap-1.5 rounded-xl border-zinc-200 text-xs dark:border-zinc-800"
        >
          <ADD className="h-3.5 w-3.5 text-primary" />
          Добавить
        </Button>

        <Button
          size="sm"
          disabled={rewritable === 0}
          onClick={() => emitAppCommand({ type: 'rewrite-by-style-notes' })}
          className="h-9 w-full gap-1.5 rounded-xl bg-primary text-xs font-semibold text-primary-foreground hover:bg-primary/90"
        >
          {/* «Переписать по замечаниям» — буквально ревизия (`REVISION`, лист с
              пером), а не «магия»: `Wand2` в блоке не остаётся. */}
          <REVISION className="h-3.5 w-3.5" />
          Переписать по замечаниям{rewritable > 0 ? ` (${rewritable})` : ''}
        </Button>
        {promotedCount > 0 ? (
          <p
            data-testid="context-style-promoted-hint"
            className="px-1 text-2xs leading-snug text-muted-foreground"
          >
            В стиле книги: {promotedCount} — в промпт не уходят.
          </p>
        ) : null}
        <Button
          size="sm"
          variant="outline"
          disabled={!canBuildRules}
          onClick={() => openRules()}
          className="h-8 w-full gap-1.5 rounded-xl border-zinc-200 text-xs dark:border-zinc-800"
        >
          <AI_GENERATE className="h-3.5 w-3.5 text-primary" />
          Собрать правила стиля
        </Button>
      </div>
    </div>
  );
};
