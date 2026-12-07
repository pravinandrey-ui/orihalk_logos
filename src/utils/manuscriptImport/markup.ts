/**
 * Модель разметки рукописи: абзацы + марки глав → главы.
 *
 * Единственный источник границ — `marks` (индекс абзаца + название + признак
 * «строка-заголовок»). Главы, план пачек и запись книги остаются производными:
 * поэтому правка в списке шага «Главы» и правка в текстовом редакторе разметки
 * не могут разойтись — они меняют один и тот же массив марок.
 *
 * Модуль разделён по швам:
 *  - `markupModel.ts` — названия, диапазоны и текст глав (читают оба слоя);
 *  - этот файл — текст → абзацы → марки, операции ручной правки и сборка;
 *  - `markupPostProcess.ts` — склейка крошечных глав, нарезка длинных, потолок
 *    числа глав и предупреждения о разметке.
 *
 * Политика склейки (решение, а не число): глава с заголовком и непустым текстом
 * не склеивается никогда — короткая сцена, эпиграф и интерлюдия остаются
 * видимыми для автора. Склеиваются только безымянные обрывки (титул,
 * оглавление, примечания) и пустая глава-номер, которая по смыслу продолжается
 * следующим заголовком.
 */
import type {
  ChapterMark,
  ManuscriptMarkup,
  MarkupParagraph,
  ParsedChapter,
  ParseWarning,
  SplitOptions,
} from './types';
import { warning } from './types';
import { classifyHeadingLine, shortHeadingLine, stripMarkdownHashes } from './headings';
import {
  chapterRanges,
  chaptersFromMarks,
  clampTitle,
  isBodyParagraph,
} from './markupModel';
import { frontMatterWarning, postProcessMarks, withWarnings } from './markupPostProcess';

/** Сколько «голых» коротких строк делает их заголовками (серия, а не одиночка). */
const MIN_SHORT_HEADING_SERIES = 3;

/**
 * Текст → абзацы. Блок — строки через пустую строку; строка-заголовок
 * вырезается в отдельный абзац даже без пустой строки вокруг (так размечены
 * рукописи TXT, где «Глава 3» стоит прямо над текстом).
 *
 * Разделители (`***`, `---`) не режут текст: это разрыв сцены внутри главы, а
 * границу по нему можно поставить руками в текстовом режиме.
 */
export function buildParagraphs(text: string, options: SplitOptions): MarkupParagraph[] {
  const lines = (text || '').replace(/\r\n?/g, '\n').split('\n');
  const paragraphs: MarkupParagraph[] = [];
  let buffer: string[] = [];

  const flush = () => {
    const body = buffer.join('\n').trim();
    if (body) paragraphs.push({ text: body, heading: false });
    buffer = [];
  };

  for (const raw of lines) {
    const line = (raw || '').replace(/[ \t\u00a0]+/g, ' ').trim();
    if (!line) {
      flush();
      continue;
    }
    const match = classifyHeadingLine(line, options);
    if (match && match.kind === 'explicit') {
      flush();
      paragraphs.push({ text: match.title, heading: true });
      continue;
    }
    buffer.push(stripMarkdownHashes(line));
  }
  flush();
  return paragraphs;
}

/**
 * Принять «голые» короткие строки заголовками — но только серией и только
 * однострочные.
 *
 * Серия считается по всему тексту: одна короткая строка («Понедельник») почти
 * всегда реплика или абзац, а три и больше — это уже разметка главами без слова
 * «глава».
 *
 * Однострочность — не косметика: блок стихов («Снег идёт» / «и не тает» /
 * «третий день») — это один многострочный абзац, и раньше он становился
 * заголовком целиком, то есть текст стихотворения исчезал из книги физически.
 */
export function acceptShortHeadings(
  paragraphs: MarkupParagraph[],
  options: SplitOptions
): MarkupParagraph[] {
  if (options.strict) return paragraphs;
  const candidates = paragraphs.map(paragraph =>
    paragraph.heading || paragraph.text.includes('\n')
      ? null
      : shortHeadingLine(paragraph.text, options)
  );
  if (candidates.filter(Boolean).length < MIN_SHORT_HEADING_SERIES) return paragraphs;
  return paragraphs.map((paragraph, index) =>
    candidates[index] ? { text: paragraph.text, heading: true } : paragraph
  );
}

/**
 * Пересборка разметки «только по явным заголовкам» (кнопка на шаге «Главы»).
 *
 * Работает по уже разобранным абзацам — повторный разбор файла не нужен. Строка
 * признаётся заголовком, только если реестр (`headings.ts`) видит в ней явное
 * ключевое слово или номер: короткие «голые» строки, принятые серией, теряют
 * статус заголовка. Тело абзаца заголовком не становится: многострочный или
 * длинный абзац отбрасывается, даже если начинается со слова «Пролог».
 */
export function strictHeadings(
  paragraphs: MarkupParagraph[],
  options: SplitOptions
): MarkupParagraph[] {
  return paragraphs.map(paragraph => {
    const singleLine = !paragraph.text.includes('\n');
    const match = singleLine ? classifyHeadingLine(paragraph.text, options) : null;
    return { text: paragraph.text, heading: match?.kind === 'explicit' };
  });
}

/** Марки по заголовкам; текст до первого заголовка — отдельная глава без названия. */
export function marksFromParagraphs(paragraphs: MarkupParagraph[]): ChapterMark[] {
  const marks: ChapterMark[] = [];
  paragraphs.forEach((paragraph, index) => {
    if (paragraph.heading) {
      marks.push({ paragraph: index, title: clampTitle(paragraph.text), heading: true });
    }
  });
  if (marks.length === 0) {
    return paragraphs.length > 0 ? [{ paragraph: 0, title: '', heading: false }] : [];
  }
  if (marks[0].paragraph > 0) marks.unshift({ paragraph: 0, title: '', heading: false });
  return marks;
}

/* ------------------------------------------------------------------ */
/* Операции над марками (ручная разметка)                              */
/* ------------------------------------------------------------------ */

const byParagraph = (a: ChapterMark, b: ChapterMark): number => a.paragraph - b.paragraph;

/** Поставить границу главы на абзаце. Абзац остаётся в тексте новой главы. */
export function insertMark(marks: ChapterMark[], paragraph: number, title = ''): ChapterMark[] {
  if (marks.some(mark => mark.paragraph === paragraph)) return marks;
  return [...marks, { paragraph, title: clampTitle(title), heading: false }].sort(byParagraph);
}

/** Убрать границу по номеру главы: её текст уходит в предыдущую главу. */
export function removeMark(marks: ChapterMark[], index: number): ChapterMark[] {
  if (index < 0 || index >= marks.length || marks.length <= 1) return marks;
  return marks.filter((_mark, at) => at !== index);
}

/** Переименовать главу по номеру (пустое название — «Глава N» при сборке). */
export function renameMark(marks: ChapterMark[], index: number, title: string): ChapterMark[] {
  return marks.map((mark, at) => (at === index ? { ...mark, title: clampTitle(title) } : mark));
}

/** Перенести границу главы на другой абзац. */
export function moveMark(marks: ChapterMark[], index: number, paragraph: number): ChapterMark[] {
  if (index < 0 || index >= marks.length) return marks;
  if (marks.some((mark, at) => at !== index && mark.paragraph === paragraph)) return marks;
  return marks
    .map((mark, at) => (at === index ? { ...mark, paragraph, heading: false } : mark))
    .sort(byParagraph);
}

/**
 * «Книга начинается здесь»: выбранный абзац становится первой главой, а всё
 * выше — фронт-маттером (остаётся в разметке, но ни в одну главу не входит).
 * Повторный вызов на уже отмеченной первой марке снимает отметку.
 */
export function setBookStart(marks: ChapterMark[], paragraph: number): ChapterMark[] {
  const at = marks.findIndex(mark => mark.paragraph === paragraph);
  if (at === 0 && marks[0].head) {
    return marks.map((mark, index) => (index === 0 ? { ...mark, head: undefined } : mark));
  }
  const target: ChapterMark = at >= 0 ? marks[at] : { paragraph, title: '', heading: false };
  const rest = marks
    .filter(mark => mark.paragraph > paragraph)
    .map(mark => (mark.head ? { ...mark, head: undefined } : mark));
  return [{ ...target, head: true }, ...rest];
}

/**
 * «Сделать заголовком» / снять заголовок у абзаца.
 *
 * Повторный вызов на настоящем заголовке возвращает строку в текст: правка
 * обратима, как и остальные операции над марками. Название берётся из самого
 * абзаца (первая строка), чтобы автор не набирал его второй раз.
 */
export function toggleParagraphHeading(
  markup: ManuscriptMarkup,
  paragraph: number
): ManuscriptMarkup {
  const { paragraphs, marks } = markup;
  const at = marks.findIndex(mark => mark.paragraph === paragraph);
  if (at >= 0 && marks[at].heading) {
    return {
      paragraphs: paragraphs.map((item, index) =>
        index === paragraph ? { ...item, heading: false } : item
      ),
      marks: marks.map((mark, index) =>
        index === at ? { ...mark, heading: false } : mark
      ),
    };
  }
  const title = clampTitle((paragraphs[paragraph]?.text ?? '').split('\n')[0] ?? '');
  const nextParagraphs = paragraphs.map((item, index) =>
    index === paragraph ? { ...item, heading: true } : item
  );
  if (at >= 0) {
    return {
      paragraphs: nextParagraphs,
      marks: marks.map((mark, index) =>
        index === at ? { ...mark, heading: true, title: mark.title || title } : mark
      ),
    };
  }
  return {
    paragraphs: nextParagraphs,
    marks: [...marks, { paragraph, title, heading: true }].sort(byParagraph),
  };
}

/** Разделить главу пополам по абзацам (быстрое исправление грубой ошибки парсера). */
export function splitMarkInHalf(
  paragraphs: MarkupParagraph[],
  marks: ChapterMark[],
  index: number
): ChapterMark[] {
  const mark = marks[index];
  const range = chapterRanges(paragraphs, marks)[index];
  if (!mark || !range) return marks;
  const usable: number[] = [];
  for (let at = range.start; at < range.end; at += 1) {
    if (at === mark.paragraph && mark.heading) continue;
    if (!isBodyParagraph(paragraphs[at])) continue;
    if ((paragraphs[at]?.text ?? '').trim()) usable.push(at);
  }
  if (usable.length < 2) return marks;
  return insertMark(marks, usable[Math.ceil(usable.length / 2)]);
}

/* ------------------------------------------------------------------ */
/* Сборка: абзацы → марки → пост-обработка → главы                     */
/* ------------------------------------------------------------------ */

interface MarkupResult {
  markup: ManuscriptMarkup;
  chapters: ParsedChapter[];
  warnings: ParseWarning[];
}

const NO_HEADINGS_MESSAGE = 'Заголовки не найдены — текст нарезан по объёму на главы.';

const FLAT_TEXT_MESSAGE =
  'Все строки рукописи похожи на заголовки — текст собран в одну главу, чтобы он не пропал.';

/**
 * Последняя страховка книги: если весь текст оказался «заголовками», главы не
 * должны стать пустыми — иначе импорт падает с «В файле нет текста», хотя текст
 * есть. Такое бывает на стихах и списках коротких строк.
 *
 * Лечим не только главы, но и разметку: строки перестают быть заголовками, и
 * остаётся одна марка. Иначе `dropEmptyChapters` выбросил бы единственную марку
 * (её текст — одни заголовки), и текст снова потерялся бы уже на выходе парсера.
 */
function flatTextFallback(
  paragraphs: MarkupParagraph[],
  options: SplitOptions
): MarkupResult | null {
  const text = paragraphs.map(paragraph => paragraph.text).join('\n\n').trim();
  if (!text) return null;
  const flat = paragraphs.map(paragraph => ({ ...paragraph, heading: false }));
  const marks: ChapterMark[] = [{ paragraph: 0, title: '', heading: false }];
  const chapters = chaptersFromMarks(flat, marks, options.fallbackFirstTitle);
  return {
    markup: { paragraphs: flat, marks },
    chapters,
    warnings: withWarnings([warning('no-headings', FLAT_TEXT_MESSAGE)], chapters),
  };
}

/** Абзацы (уже размеченные) → марки → пост-обработка → главы + предупреждения. */
function assemble(paragraphs: MarkupParagraph[], options: SplitOptions): MarkupResult {
  const hasHeadings = paragraphs.some(paragraph => paragraph.heading);
  const warnings: ParseWarning[] = [];
  if (!hasHeadings) warnings.push(warning('no-headings', NO_HEADINGS_MESSAGE));

  const processed = postProcessMarks(paragraphs, marksFromParagraphs(paragraphs), { hasHeadings });
  warnings.push(...processed.warnings);
  const front = frontMatterWarning(paragraphs, processed.marks);
  if (front) warnings.push(front);

  const chapters = chaptersFromMarks(paragraphs, processed.marks, options.fallbackFirstTitle);
  // Текст есть, а глав с текстом нет — значит заголовками оказалось всё.
  if (chapters.every(chapter => !chapter.text.trim())) {
    const flat = flatTextFallback(paragraphs, options);
    if (flat) return flat;
  }
  return {
    markup: { paragraphs, marks: processed.marks },
    chapters,
    warnings: withWarnings(warnings, chapters),
  };
}

/**
 * Текст → разметка + главы. Единая точка для всех форматов: TXT/MD подают текст
 * как есть, HTML/FB2/EPUB — уже собранный `sectionsToHeadingText`.
 */
export function buildMarkup(text: string, options: SplitOptions): MarkupResult {
  return assemble(acceptShortHeadings(buildParagraphs(text, options), options), options);
}

/**
 * Пересборка «только по явным заголовкам» без повторного разбора файла:
 * заголовками остаются лишь строки из реестра (`strictHeadings`).
 */
export function rebuildStrictMarkup(
  paragraphs: MarkupParagraph[],
  options: SplitOptions
): MarkupResult {
  return assemble(strictHeadings(paragraphs, options), { ...options, strict: true });
}

/** Разметка после ручной правки марок: марки и есть источник глав. */
export function withMarks(paragraphs: MarkupParagraph[], marks: ChapterMark[]): ManuscriptMarkup {
  return { paragraphs, marks };
}
