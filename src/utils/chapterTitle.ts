/**
 * Единый нормализатор названий глав.
 *
 * Модель регулярно отдаёт длинные заголовки вида «Глава 3: Та ночь, когда всё
 * изменилось, и никто об этом не пожалел…». В промптах теперь есть просьба
 * уложиться в 3–7 слов, но код всё равно нормализует название в единственной
 * точке — здесь. Поэтому UI, импорт, внешний чат и LLM-агенты не расходятся.
 *
 * Смысловая граница — 7 слов; лимит по символам (72) страхует от «слов-монстров».
 * Многоточие в конце не ставится никогда: именно оно читается как «обрезано».
 *
 * Первая буква названия — заглавная: «глава первая» из ответа модели или из
 * строчной правки в поле — это подпись, а не часть авторской интонации. Правило
 * живёт здесь, а не в API-канале и не в канале чата: иначе два входа давали бы
 * два разных названия.
 */

/** Граница смысла: больше семи слов заголовок перестаёт читаться как название. */
export const MAX_CHAPTER_TITLE_WORDS = 7;
/** Страховочный лимит длины: срабатывает только на очень длинных словах. */
export const MAX_CHAPTER_TITLE_CHARS = 72;

/** Markdown-акценты, которых в названии быть не должно. */
const INLINE_MARKUP = /[*_`]+/g;
/** Ведущие markdown-заголовки: `### Название`. */
const LEADING_HASHES = /^#{1,6}\s*/;
/** Ведущая нумерация и буллеты: `12.`, `3)`, `-`, `•`. */
const LEADING_ENUMERATION = /^(?:[-–—•·*]|\d{1,3}[.)])\s*/;
/** Ведущие и хвостовые кавычки (в т. ч. «ёлочки» и типографские). */
const LEADING_QUOTES = /^["'«»„“”‘’]+/;
const TRAILING_QUOTES = /["'«»„“”‘’]+$/;
/** Хвостовая пунктуация, включая многоточие и тире. */
const TRAILING_PUNCTUATION = /[\s.,;:!?…—–-]+$/;

/** Придаточное с «где/который» отделяется запятой: «Лес, где лжёт вероятность». */
const CLAUSE_COMMA = /([А-Яа-яЁё0-9»"'])\s+(где|который|которая|которое|которые)(?![А-Яа-яЁё])/gi;

/** Снимает разметку, нумерацию и обрамляющие кавычки, склеивая пробелы. */
function stripDecorations(raw: string): string {
  let text = (raw ?? '').replace(INLINE_MARKUP, ' ');
  text = text.replace(/\s+/g, ' ').trim();
  text = text.replace(LEADING_HASHES, '').replace(LEADING_ENUMERATION, '').trim();
  return stripEdges(text);
}

/** Убирает хвостовую пунктуацию и обрамляющие кавычки (в несколько слоёв). */
function stripEdges(raw: string): string {
  let text = raw;
  for (let guard = 0; guard < 5; guard += 1) {
    const before = text;
    text = text.replace(TRAILING_PUNCTUATION, '');
    text = text.replace(TRAILING_QUOTES, '');
    text = text.replace(LEADING_QUOTES, '');
    text = text.trim();
    if (text === before) break;
  }
  return text;
}

/**
 * Нормализует название главы: снимает markdown/кавычки/нумерацию, склеивает
 * пробелы, режет до 7 слов и до 72 символов по границе слова, снимает хвостовую
 * пунктуацию и многоточие, делает первую букву заглавной. Пустой результат
 * заменяется `fallback`.
 */
export function normalizeChapterTitle(
  raw: string | null | undefined,
  fallback = ''
): string {
  const cleaned = stripDecorations(String(raw ?? ''));
  if (!cleaned) return fallback;

  const words = cleaned.split(' ').filter(Boolean);
  let text = words.slice(0, MAX_CHAPTER_TITLE_WORDS).join(' ');

  if (text.length > MAX_CHAPTER_TITLE_CHARS) {
    const cut = text.slice(0, MAX_CHAPTER_TITLE_CHARS);
    const lastSpace = cut.lastIndexOf(' ');
    // Слово-монстр без пробелов режем жёстко — иначе название останется пустым.
    text = lastSpace > 0 ? cut.slice(0, lastSpace) : cut;
  }

  text = text.replace(CLAUSE_COMMA, '$1, $2');
  const trimmed = stripEdges(text);
  if (!trimmed) return fallback;
  // Капитализация — последним шагом: снятие разметки и кавычек могло открыть
  // другую первую букву.
  return trimmed[0].toUpperCase() + trimmed.slice(1);
}

/** Название уже длиннее границы (по словам или по символам) и будет сокращено. */
export function isChapterTitleTooLong(raw: string | null | undefined): boolean {
  const cleaned = stripDecorations(String(raw ?? ''));
  if (!cleaned) return false;
  const words = cleaned.split(' ').filter(Boolean);
  return (
    words.length > MAX_CHAPTER_TITLE_WORDS || cleaned.length > MAX_CHAPTER_TITLE_CHARS
  );
}
