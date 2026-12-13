/**
 * Единое разбиение текста на главы: тонкая обёртка над моделью разметки.
 *
 * Правила границ (подробности — `headings.ts` и `markup.ts`):
 *  1. явные заголовки: `# …`, «Глава 3», «Часть первая», «КНИГА II», «Пролог»,
 *     «Chapter 4», «XII» строкой;
 *  2. «голые» короткие строки — только серией от трёх и только однострочные
 *     (одиночная — это текст, многострочный блок — это стихи);
 *  3. разделители `***`/`---` — разрыв сцены внутри главы, а не граница;
 *  4. заголовков нет вовсе — нарезка по объёму и предупреждение `no-headings`.
 *
 * Пост-обработка (склейка крошечных, нарезка длинных, потолок глав) живёт на
 * марках, поэтому ручная правка на шаге «Главы» уже не отменяет её результат.
 * Правки границ делаются только над марками: второй модели («массив глав с
 * операциями слияния и разделения») в приложении нет.
 */
import type { ManuscriptMarkup, ParsedChapter, ParseWarning, SplitOptions } from './types';
import { buildMarkup } from './markup';

interface SplitResult {
  chapters: ParsedChapter[];
  warnings: ParseWarning[];
  /** Разметка — источник глав: мастер правит границы по ней. */
  markup: ManuscriptMarkup;
}

/**
 * Разбивает текст на главы. Возвращает главы, предупреждения и разметку.
 * Никогда не бросает: пустой документ — это пустой массив глав.
 */
export function splitChapters(input: string, options: SplitOptions): SplitResult {
  const text = (input || '').replace(/\r\n?/g, '\n');
  if (!text.trim()) {
    return {
      chapters: [],
      warnings: [{ code: 'empty-document', message: 'В файле нет текста.' }],
      markup: { paragraphs: [], marks: [] },
    };
  }
  return buildMarkup(text, options);
}
