/**
 * Стилевой секретарь: метки автора → правила стиля книги.
 *
 * Единственный путь из примеров в стиль книги. Секретарь возвращает операторы,
 * а не пересказ фрагмента, поэтому ответ нормализуется здесь: длина, лимиты,
 * дедуп и отброс кандидатов, которые просто повторяют начало цитаты. Ошибки не
 * глотаются — диалог правил показывает детерминированный вариант и причину.
 */
import type { Book, Chapter, GenerationChannel } from '../../types/book';
import {
  STYLE_AVOID_MAX,
  STYLE_NOTE_MAX,
  STYLE_RULES_MAX,
  STYLE_RULE_MAX,
  type ChapterStyleFeedback,
} from '../../types/styleFeedback';
import { callJsonAgent, cleanJsonString } from './call';
import { getEffectiveAgentConfig } from './config';
import { StyleSecretaryResultSchema } from '../schemas';
import { resolveMetaChannel } from '../../utils/metaChannel';
import { normalizeFeedback } from '../../utils/styleFeedback';
import {
  hasStyleRule,
  normalizeStyleRule,
  normalizeStyleRules,
  styleRuleKey,
} from '../../utils/styleRules';

/** Сколько операторов и «избеганий» просим у модели за один раз. */
export const STYLE_SECRETARY_RULES_MAX = 5;
export const STYLE_SECRETARY_AVOID_MAX = 5;
/** Длина начала цитаты, по которой узнаётся пересказ фрагмента. */
const QUOTE_PROBE_CHARS = 24;

export interface StyleSecretaryResult {
  rules: string[];
  avoid: string[];
}

/** Канал секретаря стиля: служебный агент, поэтому решает `resolveMetaChannel`. */
export function styleSecretaryChannel(
  book: Book,
  manualChannel?: GenerationChannel | null
): 'api' | 'external' {
  return resolveMetaChannel(book, 'styleSecretary', manualChannel);
}

/**
 * Кандидат правил без обобщения: заметки автора дословно и «почему» у плохих
 * меток. Нужен как фолбэк — когда ключа нет, канал внешний или модель не
 * ответила, диалог всё равно даёт то, что можно подтвердить и записать.
 */
export function deterministicStyleCandidates(
  feedback?: ChapterStyleFeedback | null
): StyleSecretaryResult {
  const normalized = normalizeFeedback(feedback);
  const rules = normalized.notes.map(note => note.text);
  const avoid = normalized.marks
    .filter(mark => mark.verdict === 'bad' && mark.note)
    .map(mark => mark.note as string);
  return { rules, avoid };
}

/** Начало цитаты в нормализованном виде — эталон «это пересказ фрагмента». */
function quoteProbes(feedback: ChapterStyleFeedback): string[] {
  return feedback.marks
    .map(mark => styleRuleKey(mark.quote).slice(0, QUOTE_PROBE_CHARS))
    .filter(probe => probe.length >= 8);
}

/**
 * Похож ли кандидат на пересказ цитаты: в нём повторяется начало фрагмента или
 * он целиком в кавычках. Такое правило бесполезно — оно работает только в этой
 * главе, а через три превратится в штамп.
 */
function isQuoteRetelling(candidate: string, probes: string[]): boolean {
  if (/[«»"]/.test(candidate)) return true;
  const key = styleRuleKey(candidate);
  if (!key) return true;
  return probes.some(probe => key.includes(probe));
}

/**
 * Нормализация ответа секретаря: длина, лимиты, дедуп и отброс пересказов.
 * Кандидаты, которые уже есть в книге, **сохраняются** — диалог помечает их
 * бейджем «уже в стиле» и снимает галочку, а не прячет молча.
 */
export function normalizeStyleSecretaryResult(
  raw: StyleSecretaryResult,
  feedback?: ChapterStyleFeedback | null,
  existing?: { rules?: string[]; avoid?: string[] }
): StyleSecretaryResult {
  const normalized = normalizeFeedback(feedback);
  const probes = quoteProbes(normalized);

  const pick = (items: string[], max: number, taken: string[]): string[] => {
    const seen = new Set(taken.map(styleRuleKey).filter(Boolean));
    const out: string[] = [];
    for (const item of items) {
      const rule = normalizeStyleRule(String(item ?? ''), STYLE_RULE_MAX);
      if (!rule) continue;
      if (isQuoteRetelling(rule, probes)) continue;
      const key = styleRuleKey(rule);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(rule);
      if (out.length >= max) break;
    }
    return out;
  };

  return {
    rules: pick(raw.rules || [], STYLE_SECRETARY_RULES_MAX, existing?.rules || []),
    avoid: pick(raw.avoid || [], STYLE_SECRETARY_AVOID_MAX, existing?.avoid || []),
  };
}

/**
 * User-промпт секретаря: текст главы, метки дословно, заметки и действующие
 * правила книги. Глава уходит целиком только когда она короткая — иначе
 * достаточно фрагментов вокруг меток, длинная книга не должна упираться в
 * контекст.
 */
export function buildStyleSecretaryUserPrompt(book: Book, chapter: Chapter): string {
  const feedback = normalizeFeedback(chapter.styleFeedback);
  const parts: string[] = [
    `[КНИГА]\nНазвание: «${book.title}»\nЖанр: ${book.genre}`,
    `[ГЛАВА ${chapter.number}]\nЗаголовок: «${chapter.title}»`,
  ];

  const marks = feedback.marks;
  if (marks.length > 0) {
    const good = marks.filter(mark => mark.verdict === 'good');
    const bad = marks.filter(mark => mark.verdict === 'bad');
    const lines: string[] = [];
    if (good.length > 0) {
      lines.push(
        `ТАК ХОРОШО:\n${good
          .map(mark => `- «${mark.quote}»${mark.note ? ` — почему: ${mark.note}` : ''}`)
          .join('\n')}`
      );
    }
    if (bad.length > 0) {
      lines.push(
        `ТАК ПЛОХО:\n${bad
          .map(mark => `- «${mark.quote}»${mark.note ? ` — почему: ${mark.note}` : ''}`)
          .join('\n')}`
      );
    }
    parts.push(`[МЕТКИ АВТОРА]\n${lines.join('\n\n')}`);
  }

  if (feedback.notes.length > 0) {
    parts.push(
      `[ЗАМЕТКИ АВТОРА К СТИЛЮ]\n${feedback.notes
        .map(note => `- ${note.text.slice(0, STYLE_NOTE_MAX)}`)
        .join('\n')}`
    );
  }

  const existingRules = normalizeStyleRules(book.styleConfig?.styleRules || [], STYLE_RULES_MAX);
  const existingAvoid = normalizeStyleRules(book.styleConfig?.styleAvoid || [], STYLE_AVOID_MAX);
  if (existingRules.length > 0 || existingAvoid.length > 0) {
    const lines: string[] = [];
    if (existingRules.length > 0) lines.push(`Правила:\n${existingRules.map(r => `- ${r}`).join('\n')}`);
    if (existingAvoid.length > 0) lines.push(`Избегать:\n${existingAvoid.map(r => `- ${r}`).join('\n')}`);
    parts.push(`[УЖЕ В СТИЛЕ КНИГИ]\n${lines.join('\n')}`);
  }

  const text = (chapter.content || '').trim();
  if (text) {
    parts.push(`[ТЕКСТ ГЛАВЫ]\n${text}`);
  }

  parts.push(
    'Обобщи метки в операторы манеры и верни JSON строго указанного формата. Правила, повторяющие цитаты или уже существующие, не нужны.'
  );

  return parts.join('\n\n');
}

/**
 * Прогон секретаря. Ошибка не превращается в пустой результат: диалог правил
 * сам покажет детерминированный фолбэк и объяснит причину («без обобщения»).
 */
export async function runStyleSecretary(book: Book, chapter: Chapter): Promise<StyleSecretaryResult> {
  const agent = getEffectiveAgentConfig('styleSecretary', book);
  const raw = await callJsonAgent({
    book,
    agent,
    userPrompt: buildStyleSecretaryUserPrompt(book, chapter),
    schemaId: 'styleSecretary',
    agentName: agent.name,
    errorLabel: 'Не удалось обобщить правила стиля',
  });
  return normalizeStyleSecretaryResult(raw, chapter.styleFeedback, {
    rules: book.styleConfig?.styleRules,
    avoid: book.styleConfig?.styleAvoid,
  });
}

/**
 * Разбор ответа чата: та же схема и та же нормализация, что у API-ветки.
 * `null` — ответ не разобрался, применять нечего.
 */
export function parseStyleSecretaryAnswer(
  raw: string,
  feedback?: ChapterStyleFeedback | null,
  existing?: { rules?: string[]; avoid?: string[] }
): StyleSecretaryResult | null {
  try {
    const parsed = StyleSecretaryResultSchema.parse(JSON.parse(cleanJsonString(raw)));
    return normalizeStyleSecretaryResult(parsed, feedback, existing);
  } catch {
    return null;
  }
}

/**
 * Есть ли в книге уже такое правило — читает диалог, чтобы пометить дубль
 * бейджем и снять галочку по умолчанию.
 */
export function isRuleAlreadyInBook(
  styleConfig: Book['styleConfig'] | undefined,
  kind: 'rules' | 'avoid',
  candidate: string
): boolean {
  const list = kind === 'rules' ? styleConfig?.styleRules : styleConfig?.styleAvoid;
  return hasStyleRule(list || [], candidate);
}
