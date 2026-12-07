import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { newStyleMark, newStyleNote } from '../../stores/chapterStyleFeedback';
import { showSuccess } from '../../utils/toast';
import { STYLE_MARK_MIN_CHARS, type StyleVerdict } from '../../types/styleFeedback';
import type { EditorPaneMode } from '../../utils/uiPrefs';
import type { MarkupEditorApi } from './MarkupTextEditor';
import type { RichEditorApi } from './rich/RichTextEditor';

/** Выделение, к которому привязана панель метки: цитата и точка её показа. */
interface PendingStyleMark {
  quote: string;
  top: number;
  left: number;
}

interface UseStyleMarkSelectionOptions {
  chapterId: string;
  mode: EditorPaneMode;
  /** Рамка текста: относительно неё считается место панели. */
  frameRef: React.RefObject<HTMLDivElement | null>;
  richApi: React.RefObject<RichEditorApi | null>;
  markupApi: React.RefObject<MarkupEditorApi | null>;
}

interface StyleMarkSelection {
  pendingMark: PendingStyleMark | null;
  /** Мышь/клавиши отпущены в тексте: пересчитать выделение и показать панель. */
  handleSelectionEvent: (event: React.SyntheticEvent) => void;
  recordMark: (verdict: StyleVerdict, note: string) => void;
  recordNote: (text: string) => void;
  close: () => void;
}

/**
 * Выделение → метка стиля. Шов редактора: `ChapterEditor` знает только текст и
 * рамку, а цитата, её место на экране и запись в книгу живут здесь.
 *
 * Место панели разное по режиму: в rich-режиме есть `Range.getBoundingClientRect`,
 * поэтому панель встаёт над выделением; у `textarea` (авторская разметка)
 * прямоугольника выделения нет — там те же кнопки закреплены в углу рамки.
 *
 * Запись идёт единственным путём — `updateChapterStyleFeedback`: пример уходит в
 * промпт этой главы, а в стиль книги — только через `StyleRulesDialog`.
 */
export function useStyleMarkSelection({
  chapterId,
  mode,
  frameRef,
  richApi,
  markupApi,
}: UseStyleMarkSelectionOptions): StyleMarkSelection {
  const updateChapterStyleFeedback = useBookStore(state => state.updateChapterStyleFeedback);
  const [pendingMark, setPendingMark] = useState<PendingStyleMark | null>(null);

  // Режим нужен обработчику, который не пересоздаётся на каждый рендер.
  const modeRef = useRef<EditorPaneMode>(mode);
  modeRef.current = mode;

  const captureSelection = useCallback(() => {
    const rich = modeRef.current === 'rich';
    const quote = rich
      ? richApi.current?.getSelectionText() ?? ''
      : markupApi.current?.getSelectionText() ?? '';
    if (quote.trim().length < STYLE_MARK_MIN_CHARS) {
      setPendingMark(null);
      return;
    }

    let top = 0;
    let left = 0;
    const frame = frameRef.current;
    if (rich && frame) {
      const selection = window.getSelection();
      if (selection && selection.rangeCount > 0) {
        const rect = selection.getRangeAt(0).getBoundingClientRect();
        const frameRect = frame.getBoundingClientRect();
        top = Math.max(8, rect.top - frameRect.top - 52);
        // Панель не уезжает за края рамки: половина её ширины — минимум отступа.
        left = Math.min(
          Math.max(rect.left - frameRect.left + rect.width / 2, 96),
          frameRect.width - 96
        );
      }
    }
    setPendingMark({ quote, top, left });
  }, [frameRef, markupApi, richApi]);

  const handleSelectionEvent = useCallback(
    (event: React.SyntheticEvent) => {
      // Клик по самой панели не должен её закрывать: выделение уже снято.
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-style-toolbar]')) return;
      captureSelection();
    },
    [captureSelection]
  );

  // Смена главы: метка относится к прежнему тексту.
  useEffect(() => {
    setPendingMark(null);
  }, [chapterId]);

  const recordMark = useCallback(
    (verdict: StyleVerdict, note: string) => {
      if (!pendingMark) return;
      const quote = pendingMark.quote;
      updateChapterStyleFeedback(chapterId, current => ({
        ...current,
        marks: [...current.marks, newStyleMark(verdict, quote, note)],
      }));
      setPendingMark(null);
      showSuccess(verdict === 'bad' ? 'Отмечено: так плохо' : 'Отмечено: так хорошо');
    },
    [chapterId, pendingMark, updateChapterStyleFeedback]
  );

  const recordNote = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      // Цитата — якорь заметки: без неё «больше действия» через главу не находит
      // себя в новом тексте и не инвалидируется после ревизии.
      const quote = pendingMark?.quote;
      setPendingMark(null);
      if (!trimmed) return;
      updateChapterStyleFeedback(chapterId, current => ({
        ...current,
        notes: [...current.notes, newStyleNote(trimmed, quote)],
      }));
      showSuccess('Заметка к стилю добавлена');
    },
    [chapterId, pendingMark, updateChapterStyleFeedback]
  );

  const close = useCallback(() => setPendingMark(null), []);

  return { pendingMark, handleSelectionEvent, recordMark, recordNote, close };
}
