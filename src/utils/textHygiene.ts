/**
 * Гигиена текста: иероглифы, омоглифы, невидимые символы и мусор чата.
 *
 * Модуль детерминированный и чистый: на вход строка, на выход — та же строка,
 * очищенная по правилам, плюс отчёт о том, что найдено. Сеть, стор и React ему
 * не нужны, поэтому его можно звать из генерации, импорта, вставки и выгрузки.
 *
 * Политика разная по каналам — и это осознанно:
 *  - `generate` — текст написан моделью для русской книги: иероглифы и артефакты
 *    чата удаляются, потому что это не авторский выбор, а сбой;
 *  - `import`  — чужой текст: ничего не удаляем молча, только сообщаем (китайское
 *    имя или цитата — законный случай);
 *  - `export`  — перед выгрузкой: сообщаем, решает автор.
 *
 * Невидимые символы (zero-width, bidi, BOM, мягкий перенос) удаляются всегда:
 * смысла в прозе они не несут, а «Антиплагиат» и детекторы считают их попыткой
 * обхода.
 */

export type HygieneMode = 'generate' | 'import' | 'export';

export type HygieneIssueKind =
  | 'cjk'
  | 'homoglyph'
  | 'invisible'
  | 'chat-artifact'
  | 'spacing';

export interface HygieneIssue {
  kind: HygieneIssueKind;
  /** Сколько вхождений нашли (для homoglyph — сколько слов починено/найдено). */
  count: number;
  /** До пяти примеров: иероглиф, слово, последовательность. */
  samples: string[];
}

export interface HygieneResult {
  text: string;
  issues: HygieneIssue[];
  /** Иероглифов больше порога: результат стоит показать автору, а не применять молча. */
  needsConfirmation: boolean;
}

/** Порог, после которого автоочистку генерации подтверждает человек. */
export const CJK_CONFIRM_RATIO = 0.005;
export const CJK_CONFIRM_COUNT = 10;

/**
 * Невидимые и управляющие символы, которых в прозе быть не должно.
 *
 * Пробел-невидимка, склейка слов, BOM, мягкий перенос, bidi-контролы,
 * variation selectors (вне эмодзи они не нужны), Unicode Tags.
 */
const INVISIBLE_RE =
  /\u00AD|\u034F|\u061C|\u180E|[\u200B-\u200F]|[\u202A-\u202E]|[\u2060-\u2064]|[\u2066-\u2069]|\uFEFF|\uFFFC/g;

/** Иероглифы и корейские слоги: Han, Hiragana, Katakana, Hangul. */
const CJK_RE = /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]/gu;

/** Артефакты копипаста из чат-ботов. */
const CHAT_ARTIFACTS: Array<[RegExp, string]> = [
  [/【[^】\n]{0,200}】/gu, ''],
  [/\[\s*cite[^\]]{0,120}\]/giu, ''],
  [/\[\s*cite_start\s*\]/giu, ''],
  [/contentReference\[oaicite:\d+\]/giu, ''],
  [/<\/?antml:cite[^>]{0,200}>/giu, ''],
];

/**
 * Латинские и греческие двойники кириллицы.
 *
 * Заменяем только внутри слова со смешанными алфавитами: обычный английский
 * термин или бренд не трогаем.
 */
const HOMOGLYPHS: Record<string, string> = {
  A: 'А', B: 'В', C: 'С', E: 'Е', H: 'Н', K: 'К', M: 'М', O: 'О', P: 'Р', T: 'Т', X: 'Х', Y: 'У',
  a: 'а', c: 'с', e: 'е', o: 'о', p: 'р', x: 'х', y: 'у',
  α: 'а', ε: 'е', ο: 'о', ρ: 'р', χ: 'х', κ: 'к', ν: 'н', τ: 'т', υ: 'и',
};

const LATIN_OR_GREEK = /[A-Za-z\u0370-\u03FF]/u;
const CYRILLIC = /[\u0400-\u04FF]/u;
const WORD_RE = /[\p{L}\p{M}]+/gu;

function pushSample(issue: HygieneIssue, sample: string): void {
  if (issue.samples.length < 5 && !issue.samples.includes(sample)) issue.samples.push(sample);
}

function cjkCount(text: string): number {
  return (text.match(CJK_RE) ?? []).length;
}

/**
 * Чистит прозу по правилам канала.
 *
 * `text` не мутируется; отчёт всегда возвращается, даже если правок не было
 * (тогда `issues` пуст).
 */
export function sanitizeText(text: string, mode: HygieneMode = 'generate'): HygieneResult {
  const source = text ?? '';
  const issues: HygieneIssue[] = [];
  let result = source;
  const cjkFound = cjkCount(source);

  // 1. Невидимые символы — всегда.
  const invisible = result.match(INVISIBLE_RE) ?? [];
  if (invisible.length > 0) {
    const issue: HygieneIssue = { kind: 'invisible', count: invisible.length, samples: [] };
    for (const ch of invisible) pushSample(issue, `U+${ch.codePointAt(0)!.toString(16).toUpperCase()}`);
    issues.push(issue);
    result = result.replace(INVISIBLE_RE, '');
  }

  // 2. Артефакты чата — всегда.
  for (const [re, replacement] of CHAT_ARTIFACTS) {
    const found = result.match(re) ?? [];
    if (found.length === 0) continue;
    const issue =
      issues.find(item => item.kind === 'chat-artifact') ??
      ({ kind: 'chat-artifact', count: 0, samples: [] } as HygieneIssue);
    issue.count += found.length;
    for (const token of found) pushSample(issue, token.slice(0, 40));
    if (!issues.includes(issue)) issues.push(issue);
    result = result.replace(re, replacement);
  }

  // 3. Иероглифы: в генерации удаляем, в импорте и выгрузке только сообщаем.
  if (cjkFound > 0) {
    const issue: HygieneIssue = { kind: 'cjk', count: cjkFound, samples: [] };
    for (const ch of result.match(CJK_RE) ?? []) pushSample(issue, ch);
    issues.push(issue);
    if (mode === 'generate') result = result.replace(CJK_RE, '');
  }

  // 4. Омоглифы: чиним только слово, которое после замены становится кириллицей.
  const homoglyphWords: string[] = [];
  result = result.replace(WORD_RE, word => {
    if (!LATIN_OR_GREEK.test(word) || !CYRILLIC.test(word)) return word;
    const repaired = [...word].map(ch => HOMOGLYPHS[ch] ?? ch).join('');
    if (LATIN_OR_GREEK.test(repaired)) return word;
    homoglyphWords.push(word);
    return repaired;
  });
  if (homoglyphWords.length > 0) {
    issues.push({ kind: 'homoglyph', count: homoglyphWords.length, samples: homoglyphWords.slice(0, 5) });
  }

  // 5. Типографика: двойные пробелы и пробел перед знаком. Разметку не трогаем.
  const spaced = result
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([,.;:!?…])/g, '$1');
  if (spaced !== result) {
    issues.push({ kind: 'spacing', count: 1, samples: [] });
    result = spaced;
  }

  // Один-два иероглифа — почти всегда случайная вставка; десяток фраз подряд
  // или заметная доля знаков — повод не применять очистку молча.
  const needsConfirmation =
    cjkFound >= CJK_CONFIRM_COUNT ||
    (cjkFound >= 3 && cjkFound / Math.max(1, [...source].length) >= CJK_CONFIRM_RATIO);

  return { text: result, issues, needsConfirmation };
}

/** Только отчёт, без правок: для предупреждений в импорте и перед выгрузкой. */
export function analyzeTextHygiene(text: string): HygieneIssue[] {
  return sanitizeText(text, 'import').issues;
}

/** Есть ли в тексте иероглифы (быстрая проверка без полного разбора). */
export function hasCjk(text: string): boolean {
  CJK_RE.lastIndex = 0;
  return CJK_RE.test(text ?? '');
}
