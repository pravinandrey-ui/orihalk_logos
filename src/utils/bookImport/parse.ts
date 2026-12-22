/**
 * Разбор ответов аналитического пайплайна импорта.
 *
 * Ответ модели — недоверенные данные: сначала `cleanJsonString` (снимает
 * markdown-обёртки и чинит обрыв), затем zod-схема, которая отбрасывает лишние
 * поля (`__proto__`, `constructor` и прочее в сущности не попадают). Невалидный
 * ответ — ошибка пачки (`BookImportError('chapter-parse')`), а не падение мастерa.
 */
import { cleanJsonString } from '../../agents/runner/call';
import {
  ExtractedEntityDiff,
} from '../../types/agent';
import {
  ImportAnalystResultSchema,
  ImportedBookMetaSchema,
  type InferredImportedBookMeta,
} from '../../agents/schemas';
import type {
  ImportChapterSummary,
  ImportIssue,
  ImportIssueSeverity,
  ImportWindow,
  ImportedBookMeta,
} from '../../types/bookImport';
import type { TargetAudience, TargetAudienceAge } from '../../types/book';
import { canonicalizeGenre } from '../../data/genreAliases';
import { EXPECTATION_MAX } from '../../data/fieldLimits';
import { normalizeBookForm, normalizeBookKind } from '../../data/workTypes';
import { normalizeMetaText } from '../proseCleaner';
import { BookImportError } from './limits';
import { clampText } from './text';
import { chaptersRangeLabel, windowLabel } from './labels';

const MAX_TITLE = 120;
const MAX_GENRE = 60;
const MAX_SYNOPSIS = 1_200;
const MAX_SUMMARY = 400;
const MAX_ISSUE = 300;
const MAX_QUOTE = 300;
const MAX_SUGGESTION = 600;

/** Дедупликация инвариантов: сравнение без регистра и лишних пробелов. */
function dedupeFacts(facts: string[] | undefined): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const fact of facts ?? []) {
    const value = (fact || '').trim();
    const key = value.toLowerCase();
    if (!value || seen.has(key)) continue;
    seen.add(key);
    result.push(value);
  }
  return result;
}

/** Собирает дифф явно: поля вне схемы в Библию не попадают. */
function toDiff(parsed: ExtractedEntityDiff): ExtractedEntityDiff {
  return {
    summaryOfEvents: parsed.summaryOfEvents,
    emotionalScore: parsed.emotionalScore,
    charactersToCreate: (parsed.charactersToCreate ?? []).map(item => ({
      ...item,
      canonFacts: dedupeFacts(item.canonFacts),
    })),
    charactersToUpdate: (parsed.charactersToUpdate ?? []).map(item => ({
      ...item,
      canonFacts: dedupeFacts(item.canonFacts),
    })),
    locationsToCreate: (parsed.locationsToCreate ?? []).map(item => ({
      ...item,
      canonFacts: dedupeFacts(item.canonFacts),
    })),
    locationsToUpdate: (parsed.locationsToUpdate ?? []).map(item => ({
      ...item,
      canonFacts: dedupeFacts(item.canonFacts),
    })),
    itemsToCreate: (parsed.itemsToCreate ?? []).map(item => ({
      ...item,
      canonFacts: dedupeFacts(item.canonFacts),
    })),
    itemsToUpdate: (parsed.itemsToUpdate ?? []).map(item => ({
      ...item,
      canonFacts: dedupeFacts(item.canonFacts),
    })),
    plotLinesToCreate: (parsed.plotLinesToCreate ?? []).map(item => ({
      ...item,
      canonFacts: dedupeFacts(item.canonFacts),
    })),
    plotLinesToUpdate: (parsed.plotLinesToUpdate ?? []).map(item => ({
      ...item,
      canonFacts: dedupeFacts(item.canonFacts),
    })),
  };
}

export interface ParsedAnalystResponse {
  diff: ExtractedEntityDiff;
  summaries: ImportChapterSummary[];
  /** Замечания только по главам набора: чужие отброшены. */
  issues: ImportIssue[];
  /** Ожидаемые главы, которых в ответе не было (приняли, но сказали вслух). */
  missingChapters: number[];
}

/** Ответ, в котором узнаётся JSON метаданных, а не разбор глав. */
function looksLikeMetaAnswer(parsed: unknown): boolean {
  if (!parsed || typeof parsed !== 'object') return false;
  const source = parsed as Record<string, unknown>;
  const hasMeta = ['title', 'genre', 'synopsis'].some(key => typeof source[key] === 'string');
  const hasAnalystFields = ['chapterSummaries', 'summaryOfEvents', 'charactersToCreate'].some(
    key => key in source
  );
  return hasMeta && !hasAnalystFields;
}

/** Ответ, в котором узнаётся разбор глав, а не метаданные. */
function looksLikeAnalystAnswer(parsed: unknown): boolean {
  if (!parsed || typeof parsed !== 'object') return false;
  const source = parsed as Record<string, unknown>;
  const hasAnalystFields = [
    'chapterSummaries',
    'summaryOfEvents',
    'charactersToCreate',
    'locationsToCreate',
  ].some(key => key in source);
  const hasMeta = ['title', 'genre', 'synopsis'].some(key => typeof source[key] === 'string');
  return hasAnalystFields && !hasMeta;
}

/**
 * Почему ответ не приняли: называем и то, что пришло, и то, что ждём.
 *
 * Числа вместо общего «ответ не тот» — правка автора: он сразу видит, какой
 * набор был скопирован в чат, и не переспрашивает интерфейс.
 */
function mismatchDetail(
  foreign: number[],
  expected: number[],
  windows?: ImportWindow[]
): string {
  const expectedText = chaptersRangeLabel(expected);
  const owner = windows?.find(window =>
    window.chapterNumbers.some(number => foreign.includes(number))
  );
  if (owner) {
    return `В ответе ${windowLabel(owner)}, а сейчас ждём ${expectedText}.`;
  }
  return `В ответе ${chaptersRangeLabel(foreign)}, а сейчас ждём ${expectedText}.`;
}

/** Дедупликация замечаний: одна и та же претензия к главе приходит разными словами. */
function dedupeIssues(issues: ImportIssue[]): ImportIssue[] {
  const seen = new Set<string>();
  const result: ImportIssue[] = [];
  for (const issue of issues) {
    const key = `${issue.chapterNumber}|${issue.issue.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(issue);
  }
  return result;
}

/**
 * Разбирает ответ аналитика набора глав. Саммари и замечания чужих глав (не из
 * этого набора) отбрасываются: писать их некуда, а «саммари главы 40» из первого
 * набора — ошибка модели, а не факт книги.
 *
 * Отдельно проверяется **адресат**: если в ответе нет ни одного саммари по
 * ожидаемым главам, но есть номера других глав (или это JSON метаданных), приём
 * отменяется с кодом `answer-mismatch`. Молча принять такой ответ значило бы
 * потерять набор и оставить автора в уверенности, что разбор прошёл.
 */
export function parseImportAnalystResponse(
  raw: string,
  chapterNumbers: number[],
  options: { windows?: ImportWindow[] } = {}
): ParsedAnalystResponse {
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleanJsonString(raw));
  } catch {
    throw new BookImportError('chapter-parse');
  }

  if (looksLikeMetaAnswer(parsed)) {
    throw new BookImportError(
      'answer-mismatch',
      `В ответе метаданные книги, а сейчас ждём ${chaptersRangeLabel(chapterNumbers)}.`
    );
  }

  let validated;
  try {
    validated = ImportAnalystResultSchema.parse(parsed);
  } catch {
    throw new BookImportError('chapter-parse');
  }

  const allowed = new Set(chapterNumbers);
  const summaries: ImportChapterSummary[] = [];
  const summaryNumbers: number[] = [];
  const foreignNumbers: number[] = [];
  for (const item of validated.chapterSummaries ?? []) {
    if (item.number <= 0) continue;
    if (!allowed.has(item.number)) {
      foreignNumbers.push(item.number);
      continue;
    }
    summaryNumbers.push(item.number);
    const summary = clampText(normalizeMetaText(item.summary), MAX_SUMMARY);
    if (!summary) continue;
    summaries.push({ number: item.number, summary });
  }

  // Ни одного попадания по ожидаемым главам, зато номера других глав есть —
  // это ответ по другому набору. Пустой список саммари при валидном диффе
  // ошибкой не считается: дифф обрабатывается как обычно.
  if (summaryNumbers.length === 0 && foreignNumbers.length > 0) {
    throw new BookImportError(
      'answer-mismatch',
      mismatchDetail(foreignNumbers, chapterNumbers, options.windows)
    );
  }

  const issues: ImportIssue[] = [];
  for (const item of validated.issues ?? []) {
    if (!allowed.has(item.chapterNumber)) continue;
    const issue = clampText(normalizeMetaText(item.issue), MAX_ISSUE);
    if (!issue) continue;
    const severity: ImportIssueSeverity = item.severity;
    issues.push({
      chapterNumber: item.chapterNumber,
      severity,
      issue,
      quote: clampText(normalizeMetaText(item.quote), MAX_QUOTE),
      suggestion: clampText(normalizeMetaText(item.suggestion), MAX_SUGGESTION),
    });
  }

  return {
    diff: toDiff(validated),
    summaries,
    issues: dedupeIssues(issues),
    missingChapters: chapterNumbers.filter(number => !summaryNumbers.includes(number)),
  };
}

/** Вход нормализации: и ответ модели, и эвристика, и ручная правка мастера. */
interface MetaInput {
  title?: string;
  genre?: string;
  synopsis?: string;
  kind?: string;
  form?: string;
  targetAge?: TargetAudienceAge;
  readerExpectation?: string;
  targetAudience?: TargetAudience;
}

/** Нормализация метаданных: жанр канонизируется, длины обрезаются. */
export function normalizeImportedMeta(
  raw: MetaInput | InferredImportedBookMeta,
  fallback: ImportedBookMeta
): ImportedBookMeta {
  const input = raw as MetaInput;
  const title = clampText(input.title || '', MAX_TITLE) || fallback.title;
  const genre =
    canonicalizeGenre(clampText(input.genre || '', MAX_GENRE), { silent: true }) || fallback.genre;
  const synopsis = clampText(input.synopsis || '', MAX_SYNOPSIS);
  // Тип из файла/модели: книга, рассказ или (на будущее) сборник. Логика одна —
  // `normalizeBookKind`, второй нормализации типа в проекте нет.
  const kind = normalizeBookKind(input.kind);

  const age = input.targetAge ?? input.targetAudience?.age ?? fallback.targetAudience?.age;
  const expectationRaw = input.readerExpectation ?? input.targetAudience?.readerExpectation;
  // Предел тот же, что у поля в мастере: иначе разбор обрезал бы текст короче,
  // чем его можно набрать (`data/fieldLimits.ts`).
  const expectation = expectationRaw
    ? clampText(expectationRaw, EXPECTATION_MAX)
    : fallback.targetAudience?.readerExpectation;

  const targetAudience =
    age || expectation
      ? {
          ...(age ? { age } : {}),
          ...(expectation ? { readerExpectation: expectation } : {}),
        }
      : undefined;

  const form = input.form
    ? normalizeBookForm(input.form)
    : fallback.form ?? (kind === 'story' ? 'story' : kind === 'collection' ? 'collection' : 'novel');

  return {
    title,
    genre,
    synopsis: synopsis || fallback.synopsis,
    kind,
    form,
    ...(targetAudience ? { targetAudience } : {}),
  };
}

/** Разбирает ответ агента метаданных. */
export function parseImportMetaResponse(
  raw: string,
  fallback: ImportedBookMeta
): ImportedBookMeta {
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleanJsonString(raw));
  } catch {
    throw new BookImportError('chapter-parse');
  }

  if (looksLikeAnalystAnswer(parsed)) {
    throw new BookImportError(
      'answer-mismatch',
      'В ответе разбор глав, а сейчас ждём метаданные книги: название, жанр и синопсис.'
    );
  }

  let validated;
  try {
    validated = ImportedBookMetaSchema.parse(parsed);
  } catch {
    throw new BookImportError('chapter-parse');
  }

  return normalizeImportedMeta(validated, fallback);
}
