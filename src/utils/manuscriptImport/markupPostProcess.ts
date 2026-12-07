/**
 * Пост-обработка марок: склейка крошечных глав, нарезка длинных, потолок числа
 * глав и предупреждения о разметке.
 *
 * Почему отдельный файл: сборка глав (`markup.ts`) и правка разметки — один шов,
 * а решения «что считать главой на выходе парсера» — другой. Второй файл держит
 * пороги и правила склейки в одном месте, поэтому `lint:size` не требует
 * дробить сборку на бессмысленные куски.
 *
 * Главное правило (решение, а не число): глава с заголовком и непустым текстом
 * не склеивается никогда. Склеиваются только пустая глава-номер (со следующей,
 * названия объединяются) и безымянный обрывок — титул, оглавление, примечания.
 */
import { BOOK_IMPORT_LIMITS } from '../bookImport/limits';
import type { ChapterMark, MarkupParagraph, ParsedChapter, ParseWarning } from './types';
import { warning } from './types';
import { clampTitle, isBodyParagraph } from './markupModel';

/** Порог предупреждения «много глав»: медианная глава короче — значит, разметка врёт. */
const MANY_CHAPTERS_MIN = 20;
const MANY_CHAPTERS_MEDIAN_CHARS = 1500;
/** Сколько номеров глав перечислять в предупреждении о склейке. */
const WARN_MERGED_LIMIT = 4;

interface PostProcessOptions {
  /** Есть ли в тексте настоящие заголовки (без них нарезка идёт по `chunkChars`). */
  hasHeadings: boolean;
}

interface PostProcessResult {
  marks: ChapterMark[];
  warnings: ParseWarning[];
}

/** Объём тела главы: абзацы-заголовки не считаются текстом. */
function bodySize(paragraphs: MarkupParagraph[], from: number, to: number): number {
  let size = 0;
  for (let at = from; at < to; at += 1) {
    if (!isBodyParagraph(paragraphs[at])) continue;
    size += (paragraphs[at]?.text ?? '').length + 2;
  }
  return size;
}

/** Конец главы по номеру марки (следующая марка или конец текста). */
function markEnd(marks: ChapterMark[], index: number, paragraphs: MarkupParagraph[]): number {
  return index + 1 < marks.length ? marks[index + 1].paragraph : paragraphs.length;
}

/** Объём одной марки по абзацам её диапазона. */
function markSize(paragraphs: MarkupParagraph[], marks: ChapterMark[], index: number): number {
  return bodySize(paragraphs, marks[index].paragraph, markEnd(marks, index, paragraphs));
}

/** Склейка названий: «Глава 1» + «Лед и Пепел» → «Глава 1. Лед и Пепел». */
function joinTitles(title: string, next: string): string {
  const first = (title || '').trim();
  const second = (next || '').trim();
  if (!first) return second;
  if (!second) return first;
  return /[.!?:]$/.test(first) ? `${first} ${second}` : `${first}. ${second}`;
}

interface TinyMergeResult {
  marks: ChapterMark[];
  /** Пустые главы с заголовком, присоединённые к следующей (номера до склейки). */
  emptyMerged: number[];
  /** Безымянные обрывки, присоединённые к предыдущей главе. */
  orphanMerged: number[];
}

/**
 * Склейка крошечных марок.
 *
 * Три разных случая, и раньше все три решались одним порогом `minChapterChars`,
 * из-за чего короткая глава с заголовком молча теряла свою границу:
 *  - пустая глава с заголовком («Глава 1» строкой, название — следующей) —
 *    склеивается со следующей, названия объединяются;
 *  - пустой/крошечный обрывок без заголовка (титул, оглавление, примечания) —
 *    уходит к предыдущей главе, при index 0 — к следующей;
 *  - глава с заголовком и непустым текстом не склеивается никогда.
 */
function mergeTinyMarks(
  paragraphs: MarkupParagraph[],
  marks: ChapterMark[],
  minChars: number
): TinyMergeResult {
  if (marks.length <= 1) return { marks, emptyMerged: [], orphanMerged: [] };
  const working: ChapterMark[] = marks.map(mark => ({ ...mark }));
  const emptyMerged: number[] = [];
  const orphanMerged: number[] = [];
  let index = 0;

  while (index < working.length) {
    const mark = working[index];
    const size = markSize(paragraphs, working, index);
    if (size >= minChars) {
      index += 1;
      continue;
    }

    const hasNext = index + 1 < working.length;
    if (size === 0) {
      if (mark.heading && hasNext) {
        const next = working[index + 1];
        working[index] = { ...mark, title: clampTitle(joinTitles(mark.title, next.title)) };
        working.splice(index + 1, 1);
        emptyMerged.push(index + 1);
        // Объединённая глава уже содержит текст следующей — перепроверяем её.
        continue;
      }
      if (index > 0) {
        working.splice(index, 1);
        orphanMerged.push(index + 1);
        index = Math.max(0, index - 1);
        continue;
      }
      if (hasNext) {
        // Первая марка пуста, предыдущей нет: её абзацы достанутся следующей.
        working.splice(0, 1);
        orphanMerged.push(1);
        continue;
      }
      break;
    }

    if (mark.heading) {
      // Короткая, но настоящая глава: интерлюдия, эпиграф, сцена.
      index += 1;
      continue;
    }
    if (index > 0) {
      working.splice(index, 1);
      orphanMerged.push(index + 1);
      index = Math.max(0, index - 1);
      continue;
    }
    index += 1;
  }

  return { marks: working, emptyMerged, orphanMerged };
}

/** Длинная глава режется по абзацам: одна пачка анализа не должна упираться в лимит. */
function splitLongMarks(
  paragraphs: MarkupParagraph[],
  marks: ChapterMark[],
  threshold: number,
  chunkChars: number
): { marks: ChapterMark[]; count: number } {
  const result: ChapterMark[] = [];
  let count = 0;

  marks.forEach((mark, index) => {
    const end = markEnd(marks, index, paragraphs);
    if (bodySize(paragraphs, mark.paragraph, end) <= threshold) {
      result.push(mark);
      return;
    }
    count += 1;
    result.push(mark);
    let acc = 0;
    let part = 1;
    for (let at = mark.paragraph; at < end; at += 1) {
      if (!isBodyParagraph(paragraphs[at])) continue;
      if (at === mark.paragraph && mark.heading) continue;
      const length = (paragraphs[at]?.text ?? '').length + 2;
      if (acc > 0 && acc + length > chunkChars && at !== mark.paragraph) {
        part += 1;
        result.push({
          paragraph: at,
          title: clampTitle(`${mark.title || 'Глава'} · ${part}`),
          heading: false,
        });
        acc = 0;
      }
      acc += length;
    }
  });

  return { marks: result, count };
}

/** Перечисление номеров глав для предупреждения: «3, 5, 8 и ещё 2». */
function listChapters(numbers: number[]): string {
  const unique = Array.from(new Set(numbers)).sort((a, b) => a - b);
  const head = unique.slice(0, WARN_MERGED_LIMIT).join(', ');
  const rest = unique.length - WARN_MERGED_LIMIT;
  return rest > 0 ? `${head} и ещё ${rest}` : head;
}

/**
 * Пост-обработка марок: склейка крошечных, нарезка длинных, потолок `maxChapters`.
 * Идемпотентна — повторный прогон на уже обработанных марках ничего не меняет.
 */
export function postProcessMarks(
  paragraphs: MarkupParagraph[],
  marks: ChapterMark[],
  options: PostProcessOptions
): PostProcessResult {
  const warnings: ParseWarning[] = [];
  const limits = BOOK_IMPORT_LIMITS;

  const merged = mergeTinyMarks(paragraphs, marks, limits.minChapterChars);
  if (merged.emptyMerged.length > 0) {
    warnings.push(
      warning(
        'merged-empty',
        `Пустые главы-номера объединены со следующими: ${listChapters(merged.emptyMerged)} — `
          + 'названия склеены.'
      )
    );
  }
  if (merged.orphanMerged.length > 0) {
    warnings.push(
      warning(
        'merged-empty',
        `Крошечные разделы без заголовка присоединены к соседним главам: `
          + `${listChapters(merged.orphanMerged)}.`
      )
    );
  }

  const threshold = options.hasHeadings ? limits.maxChapterChars : limits.chunkChars;
  const split = splitLongMarks(paragraphs, merged.marks, threshold, limits.chunkChars);
  if (split.count > 0) {
    warnings.push(
      warning('split-long', `Слишком длинных глав: ${split.count} — они разрезаны по абзацам.`)
    );
  }

  // Потолок: хвост присоединяется к последней допустимой главе — диапазон
  // последней марки всегда доходит до конца текста, поэтому ничего не теряется.
  const maxChapters = Math.max(1, limits.maxChapters);
  const capped = split.marks.length > maxChapters ? split.marks.slice(0, maxChapters) : split.marks;
  if (capped !== split.marks) {
    const dropped = split.marks.length - maxChapters;
    warnings.push(
      warning(
        'chapters-capped',
        `Глав в файле больше ${maxChapters}: последние ${dropped} присоединены к последней главе. `
          + 'Разбейте книгу на части или соберите разметку вручную.'
      )
    );
  }
  return { marks: capped, warnings };
}

/** Предупреждение «похоже, границы определены неверно» — считается по главам. */
export function manyChaptersWarning(chapters: ParsedChapter[]): ParseWarning | null {
  if (chapters.length <= MANY_CHAPTERS_MIN) return null;
  const sizes = chapters.map(chapter => chapter.text.trim().length).sort((a, b) => a - b);
  const median = sizes[Math.floor(sizes.length / 2)] ?? 0;
  if (median >= MANY_CHAPTERS_MEDIAN_CHARS) return null;
  const chars = sizes.reduce((sum, size) => sum + size, 0);
  return warning(
    'many-chapters',
    `Глав: ${chapters.length} при ${chars.toLocaleString('ru-RU')} знаках — похоже, границы `
      + 'определены неверно. Проверьте разметку: вероятно, за заголовки приняты короткие строки.'
  );
}

/** Строка похожа на пункт оглавления: «Глава 3. Пепел … 12». */
const TOC_LINE_RE = /\d+\s*$/;

/**
 * Фронт-маттер: абзацы до первой главы.
 *
 * Удалять текст нельзя, поэтому такой абзац не выкидывается — он либо входит в
 * первую главу, либо становится фронт-маттером (`head`). Предупреждение честно
 * называет последствие, а не решает за автора.
 */
export function frontMatterWarning(
  paragraphs: MarkupParagraph[],
  marks: ChapterMark[]
): ParseWarning | null {
  const first = marks[0];
  if (!first || first.head) return null;
  // Граница «первой главы» — первая марка с заголовком: безымянная марка в
  // начале текста как раз и держит фронт-маттер вместе с первой главой.
  const headed = marks.find(mark => mark.heading);
  const boundary = headed ? headed.paragraph : first.paragraph;
  if (boundary <= 0) return null;
  const before = paragraphs.slice(0, boundary).filter(part => part.text.trim());
  if (before.length < 3) return null;
  const toc = before.filter(
    part => !part.heading && part.text.length < 120 && TOC_LINE_RE.test(part.text.trim())
  );
  if (toc.length < 3) return null;
  return warning(
    'front-matter',
    `До первой главы ${before.length} абзацев: похоже на оглавление или титул — они войдут в `
      + 'первую главу. В текстовом режиме можно начать книгу с нужного абзаца.'
  );
}

/** Предупреждения с актуальным «много глав»: он считается по текущим главам. */
export function withWarnings(
  warnings: ParseWarning[],
  chapters: ParsedChapter[]
): ParseWarning[] {
  const base = warnings.filter(item => item.code !== 'many-chapters');
  const many = manyChaptersWarning(chapters);
  return many ? [...base, many] : base;
}
