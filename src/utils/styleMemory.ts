/**
 * Стилевая память книги: зачины, финалы и сенсорные приметы прошлых глав.
 *
 * Детерминированный антиповтор: никакого нового поля в книге и никакого вызова
 * модели — только текст уже написанных глав. Задача не смысловая (хронику
 * предыдущих глав даёт `contextBuilder`), а формальная: не открывать и не
 * закрывать главу теми же словами и не повторять те же запахи, звуки и телесные
 * детали, что и раньше.
 *
 * Блок уходит **только писателю**: остальные этапы работают с готовым текстом,
 * а не начинают новую главу.
 */
import type { Book } from '../types/book';

/** Глубина памяти: последние три главы — дальше сходство зачинов случайно. */
const STYLE_MEMORY_DEPTH = 3;
/** Потолок одного зачина/финала в символах. */
export const STYLE_MEMORY_SENTENCE_MAX = 160;
/**
 * Сенсорных примет на главу: две точные фразы, а не весь текст.
 *
 * Тот же урок, что у `INDEX_CHAR_BUDGET`: память живёт в volatile-блоке рядом с
 * текстом главы, и «на всякий случай больше» вытесняет то, ради чего блок нужен.
 */
const STYLE_MEMORY_SENSORY_PER_CHAPTER = 2;
/** Потолок сенсорных строк во всём блоке — четыре, иначе память дороже пользы. */
export const STYLE_MEMORY_SENSORY_MAX = 4;
/** Жестов на главу — два, во всём блоке — четыре. */
const STYLE_MEMORY_GESTURE_PER_CHAPTER = 2;
export const STYLE_MEMORY_GESTURE_MAX = 4;

const ELLIPSIS = '…';

function collapse(text: string): string {
  return (text || '').replace(/\s+/g, ' ').trim();
}

/**
 * Разбиение на предложения: конец — `.`, `!`, `?` или многоточие, за которым
 * идёт пробел или конец строки. `…` и `...` считаются одним концом, поэтому
 * кириллический текст с многоточиями не рассыпается на обрывки.
 */
export function splitSentences(text: string): string[] {
  const flat = collapse(text);
  if (!flat) return [];
  const chunks: string[] = [];
  const re = /[^.!?…]+(?:[.!?…]+|$)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(flat)) !== null) {
    const sentence = match[0].trim();
    if (sentence) chunks.push(sentence);
    // Защита от пустого совпадения на конце строки.
    if (match.index === re.lastIndex) re.lastIndex += 1;
  }
  return chunks.length > 0 ? chunks : [flat];
}

function clampSentence(sentence: string): string {
  if (sentence.length <= STYLE_MEMORY_SENTENCE_MAX) return sentence;
  const slice = sentence.slice(0, STYLE_MEMORY_SENTENCE_MAX);
  const cut = slice.lastIndexOf(' ');
  return `${(cut > 0 ? slice.slice(0, cut) : slice).replace(/[,;:—–-]+$/, '').trimEnd()}${ELLIPSIS}`;
}

/** Первое предложение текста главы — «зачин». */
export function firstSentence(text: string): string {
  const [first] = splitSentences(text);
  return first ? clampSentence(first) : '';
}

/** Последнее предложение текста главы — «финал». */
export function lastSentence(text: string): string {
  const sentences = splitSentences(text);
  const last = sentences[sentences.length - 1];
  return last ? clampSentence(last) : '';
}

/**
 * Стемы сенсорных примет: запах, звук, температура, тело.
 *
 * Список намеренно короткий и «нелипкий»: `боль(?!ше)` не ловит «больше»,
 * `гул` ищется с окончанием, чтобы «прогулка» не считалась звуком. Лишняя
 * строка в памяти не смертельна, но она занимает место, поэтому шум отсекаем
 * здесь, а не в промпте.
 */
const SENSORY_MARKERS: RegExp[] = [
  /пахн|пахл|запах/i,
  /гуд|гул(?:ом|а|у|е|$|[\s.,;:!?—–)])/i,
  /скрип/i,
  /шорох|шурш/i,
  /хруст/i,
  /звон/i,
  /стук/i,
  /грохот/i,
  /свист/i,
  /шелест/i,
  /холод|стын/i,
  /жар|тепл/i,
  /сыр|влажн/i,
  /липк/i,
  /терпк|горьк|кисл|солон/i,
  /дрож/i,
  /боль(?!ше)|болит|болел/i,
  /тяжест/i,
];

/**
 * Повторяющиеся жесты: их замечают раньше, чем «красивую» деталь.
 *
 * Список намеренно короткий и конкретный: «положил папку на стол», «посмотрел
 * на часы», «прижал ладонь к стеклу». Общие глаголы без предмета не ловим —
 * иначе память начнёт запрещать персонажам двигаться.
 */
const GESTURE_MARKERS: RegExp[] = [
  /положил[а]?\s+[^.!?]{0,40}\s+на\s+стол/i,
  /посмотрел[а]?\s+на\s+часы/i,
  /прижал[а]?\s+ладонь\s+к\s+стеклу/i,
  /пров[её]л[а]?\s+пальцем\s+по/i,
  /пот[её]р[ла]?\s+переносицу/i,
  /сжал[а]?\s+кулак/i,
];

/**
 * Сенсорные приметы текста: до `limit` предложений с запахом, звуком,
 * температурой или телесной деталью.
 *
 * Зачем помнить: «герой уже входил в подъезд с запахом мокрого бетона» — это
 * повтор, который читатель замечает раньше, чем автор. Память формальная: она
 * не оценивает качество детали, а только не даёт второй раз взять ту же.
 */
export function findSensoryAnchors(
  text: string,
  limit = STYLE_MEMORY_SENSORY_PER_CHAPTER
): string[] {
  if (limit <= 0) return [];
  const anchors: string[] = [];
  for (const sentence of splitSentences(text)) {
    if (anchors.length >= limit) break;
    if (SENSORY_MARKERS.some(marker => marker.test(sentence))) {
      anchors.push(clampSentence(sentence));
    }
  }
  return anchors;
}

/** Жесты прошлой главы, которые не стоит переносить в следующую. */
export function findGestureAnchors(
  text: string,
  limit = STYLE_MEMORY_GESTURE_PER_CHAPTER
): string[] {
  if (limit <= 0) return [];
  const anchors: string[] = [];
  for (const sentence of splitSentences(text)) {
    if (anchors.length >= limit) break;
    if (GESTURE_MARKERS.some(marker => marker.test(sentence))) {
      anchors.push(clampSentence(sentence));
    }
  }
  return anchors;
}

interface ChapterEdge {
  number: number;
  opener: string;
  closer: string;
  /** Сенсорные приметы главы — не больше `STYLE_MEMORY_SENSORY_PER_CHAPTER`. */
  sensory: string[];
  /** Повторяющиеся жесты — не больше `STYLE_MEMORY_GESTURE_PER_CHAPTER`. */
  gestures: string[];
}

/**
 * Зачины, финалы и сенсорные приметы последних `depth` глав, предшествующих
 * `chapterNumber`. Порядок — по номеру главы; одинаковые зачины и финалы
 * схлопываются (в промпте повтор не даёт новой информации, но занимает место).
 */
export function collectChapterEdges(
  book: Book | null | undefined,
  chapterNumber: number,
  depth = STYLE_MEMORY_DEPTH
): ChapterEdge[] {
  if (!book || chapterNumber <= 1) return [];
  const previous = book.chapters
    .filter(ch => ch.number < chapterNumber && (ch.content || '').trim().length > 0)
    .sort((a, b) => a.number - b.number)
    .slice(-depth);
  return previous.map(ch => ({
    number: ch.number,
    opener: firstSentence(ch.content),
    closer: lastSentence(ch.content),
    sensory: findSensoryAnchors(ch.content),
    gestures: findGestureAnchors(ch.content),
  }));
}

/**
 * Блок `[СТИЛЕВАЯ ПАМЯТЬ КНИГИ — не повторяй]`. Пустая строка — писать нечего
 * (глава 1, прошлых глав нет, в них нет текста или в тексте нет ни зачинов, ни
 * финалов, ни сенсорики): промпт не меняется.
 */
export function buildStyleMemoryBlock(
  book: Book | null | undefined,
  chapterNumber: number,
  depth = STYLE_MEMORY_DEPTH
): string {
  const edges = collectChapterEdges(book, chapterNumber, depth);
  if (edges.length === 0) return '';

  const openerKeys = new Set<string>();
  const closerKeys = new Set<string>();
  const openers: string[] = [];
  const closers: string[] = [];
  for (const edge of edges) {
    const openerKey = edge.opener.toLowerCase();
    if (edge.opener && !openerKeys.has(openerKey)) {
      openerKeys.add(openerKey);
      openers.push(`- Глава ${edge.number}: «${edge.opener}»`);
    }
    const closerKey = edge.closer.toLowerCase();
    if (edge.closer && !closerKeys.has(closerKey)) {
      closerKeys.add(closerKey);
      closers.push(`- Глава ${edge.number}: «${edge.closer}»`);
    }
  }
  const sensoryKeys = new Set<string>();
  const sensory: string[] = [];
  for (const edge of edges) {
    for (const anchor of edge.sensory) {
      if (sensory.length >= STYLE_MEMORY_SENSORY_MAX) break;
      const key = anchor.toLowerCase();
      if (sensoryKeys.has(key)) continue;
      sensoryKeys.add(key);
      sensory.push(`- Глава ${edge.number}: «${anchor}»`);
    }
  }
  const gestureKeys = new Set<string>();
  const gestures: string[] = [];
  for (const edge of edges) {
    for (const gesture of edge.gestures) {
      if (gestures.length >= STYLE_MEMORY_GESTURE_MAX) break;
      const key = gesture.toLowerCase();
      if (gestureKeys.has(key)) continue;
      gestureKeys.add(key);
      gestures.push(`- Глава ${edge.number}: «${gesture}»`);
    }
  }
  if (
    openers.length === 0 &&
    closers.length === 0 &&
    sensory.length === 0 &&
    gestures.length === 0
  ) {
    return '';
  }

  const parts: string[] = ['[СТИЛЕВАЯ ПАМЯТЬ КНИГИ — не повторяй]'];
  if (openers.length > 0) {
    parts.push(`Зачины прошлых глав (не открывай новую главу так же):\n${openers.join('\n')}`);
  }
  if (closers.length > 0) {
    parts.push(`Финалы прошлых глав (не завершай новую главу так же):\n${closers.join('\n')}`);
  }
  if (sensory.length > 0) {
    parts.push(
      `Сенсорные приметы прошлых глав (не повторяй те же запахи, звуки и телесные детали):\n${sensory.join('\n')}`
    );
  }
  if (gestures.length > 0) {
    parts.push(
      `Жесты прошлых глав (не переноси те же движения и предметы):\n${gestures.join('\n')}`
    );
  }
  parts.push(
    'Это память о форме, а не о содержании: меняй зачин и концовку, смысл главы остаётся твоим.'
  );
  return parts.join('\n');
}
