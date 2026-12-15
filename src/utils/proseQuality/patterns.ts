import type { ProseLocation, RepeatedNgram } from './types';

/**
 * Детерминированные детекторы симптомов прозы.
 *
 * Здесь нет «литературного вкуса»: только повторяемые признаки, которые можно
 * показать автору цитатой. Всё, что требует смысла (объяснён ли термин, есть ли
 * ставка в сцене), остаётся модели и отдельным проверкам.
 */

const WORD_RE = /[\p{L}\p{M}\d-]+/gu;
const SENTENCE_RE = /[^.!?…]+[.!?…]*/gu;
const PARAGRAPH_RE = /\n{2,}/gu;

const SMILE_TOKENS = new Set([
  'как',
  'словно',
  'будто',
  'точно',
  'похож',
  'похожа',
  'похоже',
  'похожи',
  'наподобие',
]);

/** «напоминать» и формы — тоже сравнение, даже без «как». */
const SIMILE_STEM = 'напомина';

/**
 * Абстрактные существительные, с которых начинать книгу рискованно: читатель
 * ещё не знает ни героя, ни места, а уже получил «согласие» или «память».
 * Список не запрет, а сигнал: если первое предложение начинается с такого
 * слова, автору стоит показать цитату.
 */
const ABSTRACT_OPENING_NOUNS = new Set([
  'согласие',
  'память',
  'время',
  'жизнь',
  'смерть',
  'страх',
  'тишина',
  'запах',
  'мысль',
  'чувство',
  'правда',
  'ложь',
  'власть',
  'судьба',
  'любовь',
  'ненависть',
  'надежда',
  'отчаяние',
  'одиночество',
  'свобода',
  'воля',
  'долг',
  'честь',
  'вина',
  'стыд',
  'боль',
  'радость',
  'печаль',
  'тоска',
  'тревога',
  'ярость',
  'гнев',
  'ужас',
  'восторг',
  'удивление',
  'сомнение',
  'решение',
  'выбор',
  'приказ',
  'документ',
  'протокол',
  'печать',
  'штамп',
  'поле',
  'повтор',
  'архив',
  'бюро',
  'клиника',
  'рынок',
  'место',
  'очередь',
  'цена',
  'год',
]);

/**
 * Маркеры клише в финале. Не «запрещённые слова», а повод посмотреть: если
 * глава заканчивается сравнением со шрамом/кожей/камнем и после этого ничего
 * не меняется, это декорация, а не финал.
 */
const CLICHE_ENDING_MARKERS = [
  'шрам',
  'кож',
  'сердц',
  'камен',
  'лёд',
  'лед',
  'пепел',
  'тень',
  'сон',
  'ветер',
  'птиц',
  'звер',
  'жук',
  'янтар',
  'стекл',
  'зеркал',
  'бездн',
  'пустот',
];

/** Служебные слова: из них не строим n-граммы, иначе повторы будут ложными. */
const STOPWORDS = new Set(
  (
    'и в во не что он на я с со как а то все она так его но да ты к у же вы за бы по ' +
    'только ее мне было вот от меня еще нет о из ему теперь когда даже ну вдруг ли ' +
    'если уже или ни быть был него до вас нибудь опять уж вам ведь там потом себя ' +
    'ничего ей может они тут где есть надо ней для мы тебя их чем была сам чтоб без ' +
    'будто чего раз тоже себе под будет ж тогда кто этот того потому этого какой ' +
    'совсем ним здесь этом один почти мой тем чтобы нее сейчас были куда зачем всех ' +
    'никогда можно при наконец два об другой хоть после над больше тот через эти нас ' +
    'про всего них какая много разве три эту моя впрочем хорошо свою этой перед иногда ' +
    'лучше чуть том нельзя такой им более всегда конечно всю между'
  ).split(/\s+/)
);

const SMELL_RE =
  /(пахл[а-яё]*|пахн[а-яё]*|запах[а-яё]*|аромат[а-яё]*|воня[а-яё]*|благоуха[а-яё]*)/giu;

/** Объяснение термина рядом с употреблением. */
const EXPLANATION_RE = /(—|–|\bэто\b|\bзначит\b|\bозначает\b|\bто есть\b|\bназывается\b|\bв смысле\b|\bпонимается\b)/iu;

export function tokenizeWords(text: string): string[] {
  return (text.match(WORD_RE) ?? []).map(word => word.toLocaleLowerCase('ru-RU'));
}

export function splitSentences(text: string): string[] {
  return (text.match(SENTENCE_RE) ?? []).map(sentence => sentence.trim()).filter(Boolean);
}

export function splitParagraphs(text: string): string[] {
  return text
    .split(PARAGRAPH_RE)
    .map(paragraph => paragraph.trim())
    .filter(Boolean);
}

export function countWords(text: string): number {
  return tokenizeWords(text).length;
}

/** Содержательные слова без служебных и коротких: для сравнения смысла фраз. */
export function contentWords(text: string): string[] {
  return tokenizeWords(text).filter(word => word.length > 3 && !STOPWORDS.has(word));
}

export function countSmellMarkers(text: string): number {
  return (text.match(SMELL_RE) ?? []).length;
}

/** Первая фраза с «пахло … и …»: нужна и счётчику, и якорю замечания. */
export function findFirstSmellTemplate(text: string): ProseLocation | null {
  for (const sentence of splitSentences(text)) {
    if (/пахл/iu.test(sentence) && /\sи\s/iu.test(sentence)) {
      const start = text.indexOf(sentence);
      return { quote: sentence, start, end: start + sentence.length };
    }
  }
  return null;
}

export function countSmellTemplates(text: string): number {
  return splitSentences(text).filter(
    sentence => /пахл/iu.test(sentence) && /\sи\s/iu.test(sentence)
  ).length;
}

export function countSimiles(text: string): number {
  return tokenizeWords(text).filter(
    word => SMILE_TOKENS.has(word) || word.startsWith(SIMILE_STEM)
  ).length;
}

export function findAbstractOpening(text: string): ProseLocation | null {
  const first = splitSentences(text)[0];
  if (!first) return null;

  const words = tokenizeWords(first);
  const head = words.slice(0, 4);
  if (!head.some(word => ABSTRACT_OPENING_NOUNS.has(word))) return null;

  const start = text.indexOf(first);
  return { quote: first, start, end: start + first.length };
}

/** Последний абзац: финал главы — это не обязательно последнее предложение. */
export function findClicheEnding(text: string): ProseLocation | null {
  const last = splitParagraphs(text).at(-1);
  if (!last) return null;

  const lower = last.toLocaleLowerCase('ru-RU');
  const hasSimile = tokenizeWords(last).some(word => SMILE_TOKENS.has(word));
  const marker = CLICHE_ENDING_MARKERS.find(item => lower.includes(item));
  if (!hasSimile || !marker) return null;

  const start = text.lastIndexOf(last);
  return { quote: last, start, end: start + last.length };
}

export interface UnexplainedTerm {
  term: string;
  quote: string;
  start: number;
  end: number;
}

/**
 * Термин без опоры: первое употребление, после которого в окне нет объяснения.
 *
 * Это не «модель поняла» — это дешёвый сигнал. Список терминов приходит
 * снаружи: из книги, жанра или будущего глоссария. Если термин встречается
 * повторно после объяснения, замечания нет.
 */
export function findUnexplainedTerms(
  text: string,
  terms: string[],
  window = 220
): UnexplainedTerm[] {
  const found: UnexplainedTerm[] = [];
  const lowerText = text.toLocaleLowerCase('ru-RU');

  for (const rawTerm of terms) {
    const term = rawTerm.trim();
    if (term.length < 3) continue;

    const index = lowerText.indexOf(term.toLocaleLowerCase('ru-RU'));
    if (index < 0) continue;

    const after = lowerText.slice(index + term.length, index + term.length + window);
    if (EXPLANATION_RE.test(after)) continue;

    const quote = text.slice(index, index + term.length);
    found.push({ term, quote, start: index, end: index + term.length });
  }

  return found;
}

/** N-граммы без служебных слов: короткие слова и местоимения не считаем. */
export function buildNgramCounts(text: string, size: number): Map<string, number> {
  const words = tokenizeWords(text).filter(
    word => word.length > 2 && !STOPWORDS.has(word) && !/^\d+$/u.test(word)
  );
  const counts = new Map<string, number>();

  for (let index = 0; index + size <= words.length; index += 1) {
    const gram = words.slice(index, index + size).join(' ');
    counts.set(gram, (counts.get(gram) ?? 0) + 1);
  }

  return counts;
}

export function findRepeatedNgrams(
  text: string,
  size = 4,
  minCount = 3
): RepeatedNgram[] {
  return [...buildNgramCounts(text, size).entries()]
    .filter(([, count]) => count >= minCount)
    .map(([textValue, count]) => ({ text: textValue, count }))
    .sort((left, right) => right.count - left.count || left.text.localeCompare(right.text));
}

/* ------------------------------------------------------------------------- *
 * Детекторы P0-4.
 *
 * Всё ниже — детерминированные признаки на той же чистой строке: никаких
 * сторов, моделей и жанровых данных. Жанр решает только пороги и серьёзность
 * через `ProseQualityOptions`, а не через содержимое этих функций.
 * ------------------------------------------------------------------------- */

interface TextSpan {
  text: string;
  start: number;
  end: number;
}

interface OffsetToken extends TextSpan {
  word: string;
}

function tokenizeWordsWithOffsets(text: string): OffsetToken[] {
  const tokens: OffsetToken[] = [];
  for (const match of text.matchAll(WORD_RE)) {
    const start = match.index ?? 0;
    tokens.push({
      word: match[0].toLocaleLowerCase('ru-RU'),
      text: match[0],
      start,
      end: start + match[0].length,
    });
  }
  return tokens;
}

function trimmedMatch(text: string, match: RegExpMatchArray): TextSpan | null {
  const raw = match[0];
  const offset = match.index ?? 0;
  const leading = raw.length - raw.trimStart().length;
  const trailing = raw.length - raw.trimEnd().length;
  const start = offset + leading;
  const end = offset + raw.length - trailing;
  if (end <= start) return null;
  return { text: text.slice(start, end), start, end };
}

function splitSentencesWithOffsets(text: string): TextSpan[] {
  const spans: TextSpan[] = [];
  for (const match of text.matchAll(SENTENCE_RE)) {
    const span = trimmedMatch(text, match);
    if (span) spans.push(span);
  }
  return spans;
}

function splitParagraphsWithOffsets(text: string): TextSpan[] {
  const spans: TextSpan[] = [];
  for (const match of text.matchAll(PARAGRAPH_RE)) {
    const span = trimmedMatch(text, match);
    if (span) spans.push(span);
  }
  // `split` returns the whole string when there is no separator — `matchAll`
  // returns nothing. Keep the same behaviour for the offset-based variant.
  if (spans.length === 0 && text.trim()) {
    const leading = text.length - text.trimStart().length;
    const trailing = text.length - text.trimEnd().length;
    spans.push({ text: text.trim(), start: leading, end: text.length - trailing });
  }
  return spans;
}

function matchesStems(word: string, stems: readonly string[]): boolean {
  return stems.some(stem => word.startsWith(stem));
}

/**
 * Маркеры физического ощущения. Сюда намеренно не попадают «красиво»,
 * «странно» и прочие оценки: сенсорная позиция — только то, что можно
 * увидеть/услышать/почувствовать телом.
 */
const SENSORY_STEMS = [
  'пахн',
  'пахл',
  'запах',
  'аромат',
  'вкус',
  'звук',
  'тишин',
  'холод',
  'тепл',
  'шум',
  'шепот',
  'эхо',
] as const;

/**
 * Абстрактные существительные в сенсорной позиции. Основа слова suffices:
 * «запах усталости», «вкус надежды», «тишина одиночества».
 */
const ABSTRACT_SENSORY_STEMS = [
  'усталост',
  'надежд',
  'одиночеств',
  'страх',
  'врем',
  'памят',
  'тишин',
  'радост',
  'судьб',
  'тоск',
  'тревог',
  'груст',
  'печал',
  'отчая',
  'счасть',
  'страдан',
  'сочувств',
  'удивл',
  'восторг',
  'гнев',
  'ярост',
  'ужас',
  'стыд',
  'свобод',
  'мысл',
  'чувств',
  'правд',
  'власт',
  'выбор',
  'решени',
  'приказ',
  'жизн',
  'смерт',
  'вечност',
  'смысл',
  'мечт',
] as const;

/** Короткие и омонимичные слова задаём точными формами. */
const ABSTRACT_SENSORY_WORDS = new Set([
  'любовь',
  'любви',
  'любовью',
  'любови',
  'боль',
  'боли',
  'болью',
  'болей',
  'вина',
  'вины',
  'вине',
  'вину',
  'виной',
  'воля',
  'воли',
  'волю',
  'волей',
  'цена',
  'цены',
  'цене',
  'цену',
  'ценой',
  'год',
  'года',
  'году',
  'годов',
  'сон',
  'сна',
  'сну',
  'сном',
]);

/** «страховка», «памятник» и т. п. — не абстракции в сенсорной позиции. */
const ABSTRACT_SENSORY_EXCLUDES = ['страхов', 'памятник'] as const;

function isAbstractSensoryWord(word: string): boolean {
  if (!word) return false;
  if (ABSTRACT_SENSORY_WORDS.has(word)) return true;
  if (matchesStems(word, ABSTRACT_SENSORY_EXCLUDES)) return false;
  return matchesStems(word, ABSTRACT_SENSORY_STEMS);
}

export const DEFAULT_ABSTRACT_SENSORY_WINDOW = 8;

/**
 * «пахло … усталости»: сенсорный маркер и абстрактное существительное в
 * окне нескольких токенов. Цитируем всё предложение — автору важно увидеть
 * всю перегруженную конструкцию, а не только два слова.
 */
export function findAbstractSensory(
  text: string,
  window = DEFAULT_ABSTRACT_SENSORY_WINDOW
): ProseLocation[] {
  const found: ProseLocation[] = [];

  for (const sentence of splitSentencesWithOffsets(text)) {
    const tokens = tokenizeWordsWithOffsets(sentence.text);
    const sensoryIndices = tokens.flatMap((token, index) =>
      matchesStems(token.word, SENSORY_STEMS) ? [index] : []
    );
    const abstractIndices = tokens.flatMap((token, index) =>
      isAbstractSensoryWord(token.word) ? [index] : []
    );

    const hit = sensoryIndices.some(sensory =>
      abstractIndices.some(
        abstract => abstract !== sensory && Math.abs(abstract - sensory) <= window
      )
    );
    if (hit) {
      found.push({ quote: sentence.text, start: sentence.start, end: sentence.end });
    }
  }

  return found;
}

const APPOSITIVE_RE =
  /(?<![\p{L}\p{M}])(?:—|–)\s*(?:смесь|сочетание|комбинация|букет)[а-яё]*/giu;
const CLAUSE_START_RE = /^(?:что|чтобы|где|когда|если|хотя|потому|зачем)(?![а-яё])/iu;

/**
 * «— смесью линолеума, чужой пыли и надежды»: три и более элемента после
 * «смесь/сочетание/комбинация/букет», хотя бы один — абстракция. Без
 * абстракции это бытовая конкретика и замечания нет.
 */
export function findAppositiveTriads(text: string): ProseLocation[] {
  const found: ProseLocation[] = [];

  for (const sentence of splitSentencesWithOffsets(text)) {
    for (const match of sentence.text.matchAll(APPOSITIVE_RE)) {
      const tail = sentence.text.slice((match.index ?? 0) + match[0].length);
      const items = tail
        .split(/\s*,\s*|\s+и\s+/u)
        .map(item => item.trim())
        .filter(item => item.length > 0 && !CLAUSE_START_RE.test(item));
      if (items.length < 3) continue;
      if (!items.some(item => tokenizeWords(item).some(isAbstractSensoryWord))) continue;

      found.push({ quote: sentence.text, start: sentence.start, end: sentence.end });
      break;
    }
  }

  return found;
}

const DOUBLE_QUALIFIER_RE =
  /(?<![\p{L}\p{M}])(?:тот\s+самый|ни\s+с\s+чем\s+не\s+спутаем[а-яё]*|особенн[а-яё]*|уникальн[а-яё]*)(?![\p{L}\p{M}])/giu;

/** Двойной усилитель: фраза целиком, без предложения вокруг. */
export function findDoubleQualifiers(text: string): ProseLocation[] {
  return [...text.matchAll(DOUBLE_QUALIFIER_RE)].map(match => {
    const start = match.index ?? 0;
    return { quote: match[0], start, end: start + match[0].length };
  });
}

/**
 * Бюджет сравнений на абзац: «как … как …» в одном абзаце уже перегруз,
 * даже если общая плотность по главе в норме.
 */
export function findSimileOverloadedParagraphs(
  text: string,
  maxPerParagraph = 1
): ProseLocation[] {
  return splitParagraphsWithOffsets(text)
    .filter(paragraph => countSimiles(paragraph.text) > maxPerParagraph)
    .map(paragraph => ({
      quote: paragraph.text,
      start: paragraph.start,
      end: paragraph.end,
    }));
}

const LATEX_PATTERNS: readonly RegExp[] = [
  /\$[^$\n]+\$/g,
  /\\(?:cup|cap|cdot|frac|sqrt|sum|int|prod|geq|leq|neq|times|infty|alpha|beta|gamma|delta|pi|theta|lambda|mu|sigma|phi|omega|in|notin|subset|subseteq|supset|forall|exists|partial|nabla)\b/g,
  /\bP\s*\(/g,
];

/** Формульная нотация в прозе. Перекрывающиеся совпадения склеиваем в одно. */
export function findLatexMath(text: string): ProseLocation[] {
  const spans: TextSpan[] = [];

  for (const pattern of LATEX_PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      const start = match.index ?? 0;
      spans.push({ text: match[0], start, end: start + match[0].length });
    }
  }

  spans.sort((left, right) => left.start - right.start || right.end - left.end);
  const merged: TextSpan[] = [];
  for (const span of spans) {
    const last = merged.at(-1);
    if (last && span.start <= last.end) {
      last.end = Math.max(last.end, span.end);
      continue;
    }
    merged.push({ ...span });
  }

  return merged.map(({ text: quote, start, end }) => ({ quote, start, end }));
}

const PAST_VERB_RE =
  /(?<![\p{L}\p{M}])(?:[а-яё]{2,}(?:лся|лась|лось|лись)|[а-яё]{2,}(?:л|ла|ло|ли))(?![\p{L}\p{M}])/giu;
// `-ем` намеренно исключено: «чаем», «крем» и т. п. — не глаголы.
const PRESENT_VERB_RE =
  /(?<![\p{L}\p{M}])(?:есть|[а-яё]{2,}(?:ет|ут|ют|ат|ят|ит|ешь|ете|ите))(?![\p{L}\p{M}])/giu;

/** Существительные с теми же окончаниями, что у глаголов. */
const PAST_NON_VERBS = new Set([
  'стул',
  'стол',
  'пол',
  'кол',
  'угол',
  'мал',
  'гол',
  'дол',
  'вол',
  'зал',
  'вал',
  'бокал',
  'канал',
  'терминал',
  'кристалл',
  'пенал',
]);
const PRESENT_NON_VERBS = new Set([
  'институт',
  'результат',
  'автомат',
  'аппарат',
  'сенат',
  'формат',
  'комплект',
  'контакт',
  'экспонат',
  'будет',
  'будут',
  'буду',
  'будешь',
  'будете',
  // Причастия на -ит — не формы настоящего времени.
  'отбит',
  'убит',
  'забит',
  'набит',
  'прибит',
]);

function countVerbForms(text: string, pattern: RegExp, exclude: Set<string>): number {
  let count = 0;
  for (const match of text.matchAll(pattern)) {
    if (!exclude.has(match[0].toLocaleLowerCase('ru-RU'))) count += 1;
  }
  return count;
}

export interface TenseShiftInfo {
  dominant: 'past' | 'present';
  past: number;
  present: number;
  /** Доля времени меньшинства среди всех найденных глагольных форм. */
  ratio: number;
  /** Первое предложение в настоящем времени — якорь для замечания. */
  quote: string;
  start: number;
  end: number;
}

/**
 * Эвристика доминирующего времени. Повтор отчёт делает только при сильном
 * смешении: обе формы представлены минимум два раза и меньшинство даёт не
 * меньше `minRatio`. Одиночное «будет» в прошедшем тексте не срабатывает.
 */
export function detectTenseShift(text: string, minRatio = 0.25): TenseShiftInfo | null {
  let past = 0;
  let present = 0;
  let firstPast: TextSpan | null = null;
  let firstPresent: TextSpan | null = null;

  for (const sentence of splitSentencesWithOffsets(text)) {
    const pastInSentence = countVerbForms(sentence.text, PAST_VERB_RE, PAST_NON_VERBS);
    const presentInSentence = countVerbForms(sentence.text, PRESENT_VERB_RE, PRESENT_NON_VERBS);
    past += pastInSentence;
    present += presentInSentence;
    if (pastInSentence > 0 && !firstPast) firstPast = sentence;
    if (presentInSentence > 0 && !firstPresent) firstPresent = sentence;
  }

  const total = past + present;
  const minority = Math.min(past, present);
  if (total < 4 || minority < 2) return null;

  const ratio = minority / total;
  if (ratio < minRatio) return null;

  const anchor = firstPresent ?? firstPast;
  if (!anchor) return null;

  return {
    // При равенстве считаем доминирующим прошедшее: это консервативнее.
    dominant: past >= present ? 'past' : 'present',
    past,
    present,
    ratio,
    quote: anchor.text,
    start: anchor.start,
    end: anchor.end,
  };
}

/** Слова-маркеры «документальной» прозы: их плотность выдаёт процедурный сюжет. */
const DOCUMENT_MARKERS = [
  'подпис',
  'протокол',
  'папк',
  'бланк',
  'архив',
  'реестр',
  'допуск',
  'журнал',
  'опись',
  'фонд',
  'квитанц',
];

/** Число вхождений документной лексики (для бюджета на главу/том). */
export function countDocumentMarkers(text: string): number {
  const lower = text.toLowerCase();
  return DOCUMENT_MARKERS.reduce((sum, word) => sum + (lower.split(word).length - 1), 0);
}

export interface ShortReplyRun {
  quote: string;
  start: number;
  end: number;
  count: number;
}

/**
 * Серии коротких реплик: три и более подряд короче пяти слов — «рубленый»
 * диалог, который модель выдаёт за динамику. Считаем реплики, начинающиеся с
 * тире, по строкам.
 */
/**
 * Однообразный синтаксис: предложения почти одной длины. Считаем коэффициент
 * вариации длины (std / mean) — это устойчивее абсолютных слов, но требует
 * минимум шести предложений, чтобы не срабатывать на коротком отрывке.
 */
export function findMonotoneSyntax(
  text: string,
  maxVariation = 0.24
): ProseLocation | null {
  const sentences = splitSentences(text);
  if (sentences.length < 6) return null;
  const lengths = sentences.map(sentence => tokenizeWords(sentence).length);
  const meaningful = lengths.filter(length => length > 0);
  if (meaningful.length < 6) return null;
  const mean = meaningful.reduce((sum, length) => sum + length, 0) / meaningful.length;
  if (mean < 4) return null;
  const variance =
    meaningful.reduce((sum, length) => sum + (length - mean) ** 2, 0) / meaningful.length;
  const variation = Math.sqrt(variance) / mean;
  if (variation >= maxVariation) return null;
  const first = sentences[0];
  const second = sentences[1];
  const quote = `${first} ${second}`.trim();
  const start = text.indexOf(first);
  return { quote, start: Math.max(0, start), end: Math.min(text.length, start + quote.length) };
}

const MECHANICAL_CONTRAST_RE =
  /(?<![\p{L}\p{M}])(?:не\s+(?:просто|только)\s+[^.!?;\n]{2,80},?\s+(?:а|но)\s+|это\s+не\s+[^.!?;\n]{2,60},?\s+(?:а|—)\s+)/giu;

/** Механические противопоставления — узнаваемый шаблон «не X, а Y». */
export function findMechanicalContrasts(text: string): ProseLocation[] {
  const found: ProseLocation[] = [];
  for (const match of text.matchAll(MECHANICAL_CONTRAST_RE)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    found.push({ quote: match[0].trim(), start, end });
  }
  return found;
}

const RETELLING_MARKER_RE =
  /(?:понял[аи]?,?\s+что|осознал[аи]?,?\s+что|вспомнил[аи]?,?\s+что|оказалось,?\s+что|как\s+выяснилось|в\s+итоге|таким\s+образом|после\s+этого|вскоре|впоследствии|события\s+развивались|затем\s+он|затем\s+она|он\s+рассказал|она\s+рассказала)/giu;

/**
 * Пересказ вместо сцены: глава сообщает итоги («он понял, что…», «вскоре…»),
 * а не показывает действие. Сигнал детерминированный и мягкий: несколько
 * tell-маркеров при полном отсутствии прямой речи и достаточном объёме.
 */
export function findRetelling(
  text: string,
  markersThreshold = 4,
  minWords = 30
): ProseLocation | null {
  if (countWords(text) < minWords) return null;
  const dialogueLines = text.split('\n').filter(line => /^\s*[—–-]\s*/.test(line));
  if (dialogueLines.length > 0) return null;
  const matches = [...text.matchAll(RETELLING_MARKER_RE)];
  if (matches.length < markersThreshold) return null;
  const first = matches[0];
  const start = first.index ?? 0;
  const spans = splitSentencesWithOffsets(text);
  const sentence = spans.find(span => start >= span.start && start <= span.end) ?? spans[0];
  if (!sentence) return null;
  return { quote: sentence.text, start: sentence.start, end: sentence.end };
}

export function findShortReplyRuns(text: string, thresholdWords = 5): ShortReplyRun[] {
  const lines = text.split('\n');
  const runs: ShortReplyRun[] = [];
  let run: { start: number; end: number; lines: string[] } | null = null;

  const flush = () => {
    if (run && run.lines.length >= 3) {
      runs.push({
        quote: run.lines.join(' '),
        start: run.start,
        end: run.end,
        count: run.lines.length,
      });
    }
    run = null;
  };

  let offset = 0;
  for (const line of lines) {
    const trimmed = line.trim();
    // В рукописи абзацы часто разделены пустой строкой: это не перебивка сцены.
    if (!trimmed) {
      offset += line.length + 1;
      continue;
    }
    // Реплика начинается с тире (—, – или -): подсветка по смещению, а не по
    // номеру строки, и ведущее тире не считается словом.
    if (!/^[—–-]\s*/.test(trimmed)) {
      flush();
      offset += line.length + 1;
      continue;
    }
    const body = trimmed.replace(/^[—–-]\s*/, '');
    const words = body.split(/\s+/).filter(Boolean).length;
    if (words < thresholdWords) {
      if (!run) {
        run = { start: offset, end: offset + line.length, lines: [trimmed] };
      } else {
        run.lines.push(trimmed);
        run.end = offset + line.length;
      }
    } else {
      flush();
    }
    offset += line.length + 1;
  }
  flush();
  return runs;
}
