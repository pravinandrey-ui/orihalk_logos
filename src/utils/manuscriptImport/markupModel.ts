/**
 * Модель разметки: название главы, диапазоны и текст глав.
 *
 * Читают её оба слоя разметки — сборка (`markup.ts`) и пост-обработка
 * (`markupPostProcess.ts`). Вынесено отдельным модулем, чтобы пост-обработка
 * (склейка, нарезка, предупреждения) не тянула за собой сборку и не получала
 * циклический импорт: `markup.ts` → `markupPostProcess.ts` → `markup.ts`.
 */
import type { ChapterMark, MarkupParagraph, ParsedChapter } from './types';
import { MAX_TITLE_CHARS } from './headings';

/** Название главы: обрезка пробелов и длины (пустая строка допустима). */
export function clampTitle(raw: string): string {
  const title = (raw || '').replace(/\s+/g, ' ').trim();
  return title.length > MAX_TITLE_CHARS ? `${title.slice(0, MAX_TITLE_CHARS - 1)}…` : title;
}

/** Название главы с запасным вариантом, если своего нет. */
function normalizeImportedTitle(raw: string, fallback: string): string {
  return clampTitle(raw) || fallback;
}

/** Абзац-заголовок — это название, а не текст: в тело главы он не попадает. */
export function isBodyParagraph(paragraph: MarkupParagraph | undefined): boolean {
  return !!paragraph && !paragraph.heading;
}

/**
 * Граница главы как диапазон абзацев `[start, end)`.
 *
 * Первая марка с `head` начинает книгу: абзацы выше не входят ни в одну главу —
 * так титул и оглавление перестают быть «первой главой», но остаются в разметке
 * и могут быть возвращены.
 */
export function chapterRanges(
  paragraphs: MarkupParagraph[],
  marks: ChapterMark[]
): Array<{ start: number; end: number }> {
  return marks.map((mark, index) => ({
    start: index === 0 ? (mark.head ? mark.paragraph : 0) : mark.paragraph,
    end: index + 1 < marks.length ? marks[index + 1].paragraph : paragraphs.length,
  }));
}

/** Текст глав по маркам: абзацы-заголовки в тело не попадают никогда. */
export function chapterTexts(paragraphs: MarkupParagraph[], marks: ChapterMark[]): string[] {
  const ranges = chapterRanges(paragraphs, marks);
  return marks.map((_mark, index) => {
    const range = ranges[index];
    const parts: string[] = [];
    for (let at = range.start; at < range.end; at += 1) {
      const paragraph = paragraphs[at];
      // Строка-заголовок — название, а не текст: в тело главы она не попадает.
      if (!isBodyParagraph(paragraph)) continue;
      const text = paragraph?.text ?? '';
      if (text.trim()) parts.push(text);
    }
    return parts.join('\n\n');
  });
}

/** Главы — производное от марок (1:1 по индексам, чтобы номера не разъезжались). */
export function chaptersFromMarks(
  paragraphs: MarkupParagraph[],
  marks: ChapterMark[],
  fallbackFirstTitle = ''
): ParsedChapter[] {
  const texts = chapterTexts(paragraphs, marks);
  return marks.map((mark, index) => ({
    title: normalizeImportedTitle(
      mark.title,
      index === 0 && fallbackFirstTitle ? fallbackFirstTitle : `Глава ${index + 1}`
    ),
    text: texts[index],
  }));
}
