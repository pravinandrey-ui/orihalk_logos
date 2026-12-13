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
const PARAGRAPH_RE = /\n{2,}/u;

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
  return tokenizeWords(text).filter(word => SMILE_TOKENS.has(word)).length;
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
