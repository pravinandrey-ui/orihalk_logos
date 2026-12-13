import type { KeyboardEvent } from 'react';
import type { EditorMarkId } from '../../../utils/editorMarkup';

/**
 * Метрики текста редактора. Один класс на оба режима показа: переключение
 * «стили / разметка видна» не должно менять вёрстку колонки.
 *
 * Выравнивание — настройка автора (`EditorPrefs.textAlign`). По умолчанию
 * по ширине, как страница книги; левый край остаётся выбором для узкой колонки.
 */
export const RICH_TEXT_CLASS =
  'font-serif text-base leading-[1.85] tracking-normal whitespace-pre-wrap break-words';

/** Класс выравнивания прозы: слева или по ширине с переносами. */
export function textAlignClass(align: 'left' | 'justify'): string {
  return align === 'justify' ? 'text-justify [hyphens:auto]' : 'text-left';
}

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
