import type { KeyboardEvent } from 'react';
import type { EditorMarkId } from '../../../utils/editorMarkup';

/**
 * Метрики текста редактора. Один класс на оба режима показа: переключение
 * «стили / разметка видна» не должно менять вёрстку колонки.
 *
 * Проза выравнивается по ширине с переносами: колонка читается как страница
 * книги, а не как «рваный» набор строк. Диалоги, заметки и планы сюда не
 * попадают — по ширине идёт только текст главы.
 */
export const RICH_TEXT_CLASS =
  'font-serif text-base leading-[1.85] tracking-normal whitespace-pre-wrap break-words text-justify [hyphens:auto]';

/** Общие хоткеи марок — один источник для обоих режимов редактора. */
export function resolveMarkShortcut(
  event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>
): EditorMarkId | null {
  if (!event.metaKey && !event.ctrlKey) return null;
  if (event.altKey) return null;
  const key = event.key.toLowerCase();
  if (event.shiftKey && key === 'q') return 'quote';
  if (event.shiftKey && key === 's') return 'system';
  // Сноска, список и разрыв сцены — те же марки реестра, значит и хоткеи здесь:
  // подпись кнопки и клавиша не могут разъехаться.
  if (event.shiftKey && key === 'n') return 'footnote';
  if (event.shiftKey && key === 'l') return 'list';
  if (event.shiftKey && key === 'd') return 'scene';
  if (event.shiftKey) return null;
  if (key === 'b') return 'bold';
  if (key === 'i') return 'italic';
  if (key === 'u') return 'underline';
  return null;
}
