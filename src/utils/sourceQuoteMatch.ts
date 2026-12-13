/**
 * Терпимая проверка `sourceQuote` Хранителя мира.
 *
 * Модель цитирует «на глаз»: меняет падеж, вставляет слово, ставит многоточие,
 * путает ё/е и кавычки. Точное `includes` отбрасывало корректные правки, и
 * Библия молча теряла факты. Здесь два уровня:
 *
 *  - нормализованное вхождение (регистр, ё/е, пунктуация, пробелы);
 *  - покрытие токенов в одном предложении с послаблением на морфологию.
 *
 * Функция намеренно не принимает «набор слов из разных предложений»: цитата
 * должна подтверждать изменение в одном месте текста.
 */

export interface SourceQuoteMatchOptions {
  /** Доля токенов цитаты, найденных в одном предложении. По умолчанию 0.8. */
  minTokenOverlap?: number;
  /** Ниже этого числа токенов fuzzy-сравнение не включается. По умолчанию 4. */
  minTokensForFuzzy?: number;
  /** Порог похожести двух токенов (0–1). По умолчанию 0.8. */
  tokenSimilarity?: number;
}

const DEFAULT_OPTIONS: Required<SourceQuoteMatchOptions> = {
  minTokenOverlap: 0.8,
  minTokensForFuzzy: 3,
  tokenSimilarity: 0.8,
};

/** Нормализация для точного вхождения: без пунктуации, ё → е, один пробел. */
export function normalizeSourceQuote(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[«»„“”‟"]/g, ' ')
    .replace(/[‘’‚‛']/g, ' ')
    .replace(/[–—―−-]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokens(text: string): string[] {
  const normalized = normalizeSourceQuote(text);
  return normalized ? normalized.split(' ') : [];
}

/** Dice-коэффициент по биграммам: терпит падеж, число и мелкие опечатки. */
export function tokenSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 3 || b.length < 3) return 0;
  const bigrams = (value: string): Map<string, number> => {
    const map = new Map<string, number>();
    for (let i = 0; i < value.length - 1; i += 1) {
      const gram = value.slice(i, i + 2);
      map.set(gram, (map.get(gram) ?? 0) + 1);
    }
    return map;
  };
  const left = bigrams(a);
  const right = bigrams(b);
  let intersection = 0;
  let leftCount = 0;
  let rightCount = 0;
  for (const count of left.values()) leftCount += count;
  for (const count of right.values()) rightCount += count;
  for (const [gram, count] of left) {
    const other = right.get(gram);
    if (other) intersection += Math.min(count, other);
  }
  if (leftCount === 0 || rightCount === 0) return 0;
  return (2 * intersection) / (leftCount + rightCount);
}

/**
 * Покрытие токенов цитаты в предложении с сохранением порядка.
 *
 * Порядок важен: «компас на столе» подтверждается, а «стол компас» — нет.
 * Вставленные слова и падежи допускаются.
 */
export function orderedTokenCoverage(
  quoteTokens: string[],
  sentenceTokens: string[],
  similarity = 0.8
): number {
  if (quoteTokens.length === 0 || sentenceTokens.length === 0) return 0;
  let cursor = 0;
  let matched = 0;
  for (const quoteToken of quoteTokens) {
    let found = -1;
    for (let i = cursor; i < sentenceTokens.length; i += 1) {
      if (tokenSimilarity(quoteToken, sentenceTokens[i]) >= similarity) {
        found = i;
        break;
      }
    }
    if (found >= 0) {
      matched += 1;
      cursor = found + 1;
    }
  }
  return matched / quoteTokens.length;
}

/** Грубое деление на предложения: цитата должна жить в одном предложении. */
function sentences(text: string): string[] {
  return (text || '')
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?…])\s+/)
    .map(item => item.trim())
    .filter(Boolean);
}

function fragmentMatches(fragment: string, chapterContent: string): boolean {
  const normalizedFragment = normalizeSourceQuote(fragment);
  if (!normalizedFragment) return false;
  if (normalizeSourceQuote(chapterContent).includes(normalizedFragment)) return true;
  const fragmentTokens = tokens(fragment);
  if (fragmentTokens.length < 2) return false;
  for (const sentence of sentences(chapterContent)) {
    const sentenceTokens = tokens(sentence);
    if (sentenceTokens.length === 0) continue;
    if (orderedTokenCoverage(fragmentTokens, sentenceTokens) >= 0.8) return true;
  }
  return false;
}

/**
 * Подтверждает ли текст главы цитату.
 *
 * 1. Точное вхождение после нормализации.
 * 2. Цитата с многоточием: каждые 2+ осмысленных фрагмента находятся отдельно.
 * 3. Fuzzy: токены цитаты покрыты одним предложением главы.
 */
export function sourceQuoteMatches(
  quote: string,
  chapterContent: string,
  options: SourceQuoteMatchOptions = {}
): boolean {
  const settings = { ...DEFAULT_OPTIONS, ...options };
  const normalizedQuote = normalizeSourceQuote(quote);
  const normalizedChapter = normalizeSourceQuote(chapterContent);
  if (!normalizedQuote || !normalizedChapter) return false;

  if (normalizedChapter.includes(normalizedQuote)) return true;

  const fragments = (quote || '')
    .split(/(?:…|\.{3,})/)
    .map(item => item.trim())
    .filter(Boolean);
  if (fragments.length > 1) {
    const meaningful = fragments.filter(item => tokens(item).length >= 2);
    if (meaningful.length >= 2 && meaningful.every(item => fragmentMatches(item, chapterContent))) {
      return true;
    }
  }

  const quoteTokens = tokens(quote);
  if (quoteTokens.length < settings.minTokensForFuzzy) return false;

  for (const sentence of sentences(chapterContent)) {
    const sentenceTokens = tokens(sentence);
    // Слишком длинное предложение — это уже не цитата, а «слова где-то рядом».
    if (sentenceTokens.length === 0 || sentenceTokens.length > quoteTokens.length * 3 + 10) {
      continue;
    }
    if (
      orderedTokenCoverage(quoteTokens, sentenceTokens, settings.tokenSimilarity) >=
      settings.minTokenOverlap
    ) {
      return true;
    }
  }

  return false;
}
