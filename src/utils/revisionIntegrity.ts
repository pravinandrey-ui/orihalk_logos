import type { RevisionPatch } from './patchApplier';
import { contentWords, splitSentences } from './proseQuality';

/**
 * Целостность ревизии: патч не должен менять факт в одном месте, оставляя
 * зависимые упоминания в другом.
 *
 * Это не «модель поняла» — это дешёвый детерминированный сигнал. Он ловит
 * ровно тот класс дефектов, который автор увидел в главе 1 «Повтора»: на
 * второй странице согласия одно утверждение, а через абзац — противоположное.
 *
 * Правило: `dependent-fact` — блокер (нужна полная переработка или список
 * зависимых патчей); `contradictory-subject` — предупреждение (автор решает,
 * это противоречие или два разных ракурса).
 */

export type RevisionIntegrityIssueKind = 'dependent-fact' | 'contradictory-subject';

export interface RevisionIntegrityIssue {
  kind: RevisionIntegrityIssueKind;
  severity: 'P0' | 'P1' | 'P2';
  message: string;
  quote?: string;
  start?: number;
  end?: number;
  patchIndex?: number;
}

export interface RevisionIntegrityInput {
  original: string;
  revised: string;
  /** Применённые патчи: по ним проверяются зависимости. Полный текст — пустой список. */
  patches?: RevisionPatch[];
  /** Дополнительные субъекты для проверки противоречий. */
  subjectTerms?: string[];
}

export interface RevisionIntegrityReport {
  ok: boolean;
  issues: RevisionIntegrityIssue[];
  /** Нужна полная переработка, а не точечная правка. */
  requiresWholePass: boolean;
}

/**
 * Субъекты-документы, у которых «что написано» — факт, а не стиль.
 *
 * Алиасы нужны потому, что модель и автор называют один документ по-разному:
 * «вторая страница», «на втором», «второй лист». Если патч меняет один алиас,
 * зависимые упоминания другого обязаны быть обновлены.
 */
const SUBJECT_ALIASES: Record<string, string[]> = {
  'вторая страница': ['вторая страница', 'на втором', 'второй лист', 'второй странице'],
  'копия входа': ['копия входа', 'копия протокола'],
  'лист седьмой службы': ['лист седьмой службы', 'лист седьмой'],
  'печать 2112': ['печать 2112', 'печать 2112 года'],
  'штамп': ['штамп'],
  'расписка': ['расписка'],
  'протокол': ['протокол'],
};

/** Глаголы/маркеры утверждения: без них предложение — описание, а не факт. */
const CLAIM_RE =
  /(получ|останет|остал|перечисл|содерж|говорил|сказано|значит|будет|был[а-я]*|оказал|предусматрив|разреш|запрещ|подпис|печать|штамп|копи|лист)/iu;

const HARD_FACT_RE = /\b\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?\b|\b\d{3,4}\b|«[^»]{3,40}»/gu;

function lower(value: string): string {
  return value.toLocaleLowerCase('ru-RU');
}

function aliasesFor(subject: string, extra: string[]): string[] {
  return [...(SUBJECT_ALIASES[subject] ?? [subject]), ...extra].map(lower);
}

function subjectsIn(text: string): string[] {
  const source = lower(text);
  return Object.entries(SUBJECT_ALIASES)
    .filter(([, aliases]) => aliases.some(alias => source.includes(lower(alias))))
    .map(([subject]) => subject);
}

function hardFacts(text: string): string[] {
  const facts = text.match(HARD_FACT_RE) ?? [];
  return [...new Set(facts.map(item => lower(item.replace(/^«|»$/gu, ''))))];
}

function removeFirst(source: string, fragment: string): string {
  const index = source.indexOf(fragment);
  if (index < 0) return source;
  return source.slice(0, index) + source.slice(index + fragment.length);
}

function sentenceAround(text: string, token: string): string | undefined {
  const index = lower(text).indexOf(lower(token));
  if (index < 0) return undefined;
  return splitSentences(text).find(sentence => lower(sentence).includes(lower(token)));
}

function countOutside(source: string, token: string): number {
  const sourceLower = lower(source);
  const tokenLower = lower(token);
  if (!tokenLower) return 0;
  let count = 0;
  let index = sourceLower.indexOf(tokenLower);
  while (index >= 0) {
    count += 1;
    index = sourceLower.indexOf(tokenLower, index + tokenLower.length);
  }
  return count;
}

function checkPatchDependencies(
  original: string,
  patch: RevisionPatch,
  patchIndex: number
): RevisionIntegrityIssue[] {
  const issues: RevisionIntegrityIssue[] = [];
  const outside = removeFirst(original, patch.find);

  // 1. Документ/страница: патч меняет описание, а другой абзац говорит о том же.
  for (const subject of subjectsIn(patch.find)) {
    const aliases = aliasesFor(subject, []);
    const stillMentioned = aliases.some(alias => lower(outside).includes(alias));
    if (!stillMentioned) continue;
    const quote = aliases
      .map(alias => sentenceAround(outside, alias))
      .find((sentence): sentence is string => Boolean(sentence));
    issues.push({
      kind: 'dependent-fact',
      severity: 'P0',
      patchIndex,
      message: `Патч меняет «${subject}», но тот же документ упоминается ещё раз вне патча. Обновите зависимые абзацы или верните главу целиком.`,
      quote,
      start: quote ? outside.indexOf(quote) : undefined,
      end: quote ? outside.indexOf(quote) + quote.length : undefined,
    });
  }

  // 2. Жёсткие факты: числа, даты, цитаты. Имя/местоимение сюда не входит —
  //    замена имени на «она» может быть законной, а вот дата — нет.
  const factsInFind = hardFacts(patch.find);
  const factsInReplace = new Set(hardFacts(patch.replace));
  for (const fact of factsInFind) {
    if (factsInReplace.has(fact)) continue;
    const count = countOutside(outside, fact);
    if (count === 0) continue;
    const quote = sentenceAround(outside, fact);
    issues.push({
      kind: 'dependent-fact',
      severity: 'P0',
      patchIndex,
      message: `Факт «${fact}» меняется в патче, но встречается ещё ${count} раз вне него. Обновите зависимые упоминания.`,
      quote,
      start: quote ? outside.indexOf(quote) : undefined,
      end: quote ? outside.indexOf(quote) + quote.length : undefined,
    });
  }

  return issues;
}

function jaccard(left: string[], right: string[]): number {
  const a = new Set(left);
  const b = new Set(right);
  if (a.size === 0 && b.size === 0) return 1;
  let intersection = 0;
  for (const item of a) if (b.has(item)) intersection += 1;
  return intersection / (a.size + b.size - intersection);
}

/**
 * Противоречие внутри одного субъекта: две фразы говорят о документе разное.
 *
 * Порог намеренно грубый: сравниваются только фразы с маркером утверждения и
 * хотя бы тремя содержательными словами. Это ловит «на втором — что получит»
 * против «вторая страница — что останется», но не трогает два нейтральных
 * упоминания.
 */
export function checkContradictorySubjectClaims(
  text: string,
  extraSubjects: string[] = []
): RevisionIntegrityIssue[] {
  const issues: RevisionIntegrityIssue[] = [];
  const sentences = splitSentences(text);
  const subjects = [...new Set([...Object.keys(SUBJECT_ALIASES), ...extraSubjects])];

  for (const subject of subjects) {
    const aliases = aliasesFor(subject, extraSubjects);
    const mentions = sentences
      .map((sentence, index) => ({ sentence, index }))
      .filter(
        item =>
          aliases.some(alias => lower(item.sentence).includes(alias)) && CLAIM_RE.test(item.sentence)
      );

    for (let left = 0; left < mentions.length; left += 1) {
      for (let right = left + 1; right < mentions.length; right += 1) {
        const leftWords = contentWords(mentions[left].sentence);
        const rightWords = contentWords(mentions[right].sentence);
        if (leftWords.length < 3 || rightWords.length < 3) continue;
        if (jaccard(leftWords, rightWords) >= 0.2) continue;

        const quote = `${mentions[left].sentence} … ${mentions[right].sentence}`;
        issues.push({
          kind: 'contradictory-subject',
          severity: 'P1',
          message: `«${subject}» описан дважды по-разному: проверьте, это противоречие или два ракурса.`,
          quote,
          start: text.indexOf(mentions[left].sentence),
          end: text.indexOf(mentions[right].sentence) + mentions[right].sentence.length,
        });
      }
    }
  }

  return issues;
}

/**
 * Полная проверка ревизии.
 *
 * `requiresWholePass` включается только на `dependent-fact`: это дефект, который
 * точечным патчем не исправить. Противоречия-предупреждения не блокируют запись,
 * но показываются автору.
 */
export function checkRevisionIntegrity(input: RevisionIntegrityInput): RevisionIntegrityReport {
  const issues: RevisionIntegrityIssue[] = [];
  for (const [index, patch] of (input.patches ?? []).entries()) {
    issues.push(...checkPatchDependencies(input.original, patch, index));
  }
  issues.push(...checkContradictorySubjectClaims(input.revised, input.subjectTerms));

  return {
    ok: issues.length === 0,
    issues,
    requiresWholePass: issues.some(issue => issue.kind === 'dependent-fact' && issue.severity === 'P0'),
  };
}
