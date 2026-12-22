/** Встроенные агенты этапов: обёртки «user-промпт → вызов → нормализация результата». */

import { ContinuityCheckResult, CritiqueResult, ExtractedEntityDiff } from '../../types/agent';
import { Book } from '../../types/book';
import { useSettingsStore } from '../../stores/useSettingsStore';
import {
  ProseGenerationResult,
  cleanGeneratedProse,
  splitProseAndContinuation,
} from '../../utils/proseCleaner';
import { sanitizeText } from '../../utils/textHygiene';
import { countWords } from '../../utils/words';
import { mergeContinuity, runStructuralContinuity } from '../../utils/structuralContinuity';
import { sourceQuoteMatches } from '../../utils/sourceQuoteMatch';
import { errorMessage } from '../../utils/jsonValue';
import type { RejectedDiffRecord } from '../../types/revision';
import { agentCallRoute, type CallRoute } from '../../utils/stageModelRouting';

import { STAGE_CALL, callJsonAgent, callWithFallback, cleanJsonString, isUserAbort } from './call';
import {
  continuationTail,
  endsAtSentenceBoundary,
  mergeContinuation,
  proseBoundaryProblem,
} from './proseBoundary';
import {
  applyQuoteRepairs,
  buildQuoteRepairPrompt,
  parseQuoteRepairs,
  QUOTE_REPAIR_SYSTEM_PROMPT,
  shouldAutoRepairQuotes,
} from './quoteRepair';
import { isJsonRepaired } from '../jsonStage';
import { getEffectiveAgentConfig, resolveAgentSystemPrompt, stageTemperature } from './config';
import { normalizeChapterMeta, type ChapterMeta } from './chapterMetaAgent';
import {
  buildBetaReaderUserPrompt,
  buildContinuityCheckerUserPrompt,
  buildCriticUserPrompt,
  buildEditorUserPrompt,
  buildEntityExtractorUserPrompt,
  buildWriterContinuationPrompt,
  buildWriterUserPrompt,
} from './promptBuilders';
import type { TokenHandler } from './context';

// 1. Планировщик главы живёт в `outline.ts` (`runChapterPlanner`) — одной
// реализацией. Второй раннер плана (`runOutliner`) был её точной копией и
// разъезжался с ней (например, температурой этапа), поэтому удалён.

// 2. Writer (Мастер прозы)
export async function runWriter(
  book: Book,
  targetChapterNumber: number,
  chapterPlan: string,
  onToken?: TokenHandler,
  /** Маршрут модели этапа: он важнее маршрута «по агенту». */
  route?: CallRoute | null,
  /** Указание на прогон: сессионное, в книгу не пишется. */
  runDirective?: string,
  /** Непрерывный прогон: P0/P1-цитаты прошлой главы идут в «не повторять» без вопроса. */
  autoLearnStyle = false
): Promise<ProseGenerationResult> {
  const agent = getEffectiveAgentConfig('writer', book);
  const userPrompt = buildWriterUserPrompt(
    book,
    targetChapterNumber,
    chapterPlan,
    runDirective,
    autoLearnStyle
  );

  const raw = await callWithFallback(
    resolveAgentSystemPrompt(agent, book),
    userPrompt,
    stageTemperature(agent, route),
    false,
    agent.name,
    onToken,
    agent.maxTokens,
    route ?? agentCallRoute(agent.id, book),
    book.id,
    // Этап, а не диалог: история прошлых вызовов агента не подмешивается.
    STAGE_CALL
  );
  const first = splitProseAndContinuation(raw);
  // Локальные модели обрывают ответ на ~700 словах. Глава на 2–3 тыс. слов —
  // это не «модель не справилась», а несколько дозапросов с последнего абзаца.
  // Продолжение идёт тем же маршрутом и тем же системным промптом, поэтому
  // провенанс и расход остаются у этапа «Текст».
  // Без явного ориентира не требуем добивать главу до придуманного числа:
  // продолжаем только оборванную фразу.
  const targetMin = book.generationConfig?.chapterWordRange?.min ?? 0;
  const targetMax = book.generationConfig?.chapterWordRange?.max;
  let prose = first.prose;
  // Продолжаем не только пока мало слов, но и пока ответ не закончен. Иначе
  // оборванный хвост («Или я активи…») уходил в книгу как авторский приём.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const words = countWords(prose);
    const tooShort = words < targetMin;
    const incomplete = !endsAtSentenceBoundary(prose);
    const tooLong = typeof targetMax === 'number' && words >= targetMax;
    if (incomplete && attempt === 0 && words === 0) break;
    if (!incomplete && (tooLong || !tooShort)) break;
    // Верхняя граница достигнута, но фраза не закрыта: просим минимум, чтобы
    // закончить предложение, а не писать ещё одну сцену.
    const remaining = Math.max(0, targetMin - words);
    const requested = incomplete && tooLong ? 300 : Math.min(800, Math.max(300, remaining));
    const continuationPrompt = buildWriterContinuationPrompt(
      book,
      targetChapterNumber,
      chapterPlan,
      prose,
      requested,
      continuationTail(prose)
    );
    const continuationRaw = await callWithFallback(
      resolveAgentSystemPrompt(agent, book),
      continuationPrompt,
      stageTemperature(agent, route),
      false,
      agent.name,
      onToken,
      agent.maxTokens,
      route ?? agentCallRoute(agent.id, book),
      book.id,
      STAGE_CALL
    );
    const continuation = splitProseAndContinuation(continuationRaw).prose.trim();
    if (continuation.length < 80) break;
    prose = mergeContinuation(prose, continuation);
  }
  if (!endsAtSentenceBoundary(prose)) {
    throw new Error(`Мастер прозы: ${proseBoundaryProblem(prose) ?? 'ответ оборван'}`);
  }
  // Короткая глава — не готовая: живой прогон сохранил 604 слова при минимуме
  // 1400, потому что дозапрос вернул пустоту и цикл молча вышел. Лучше оставить
  // главу несохранённой и повторить этап, чем отдать автору огрызок.
  const finalMin = Math.max(1, Math.round(targetMin * 0.7));
  const finalWords = countWords(prose);
  if (targetMin > 0 && countWords(first.prose) > 0 && finalWords < finalMin) {
    throw new Error(
      `Мастер прозы: глава слишком короткая (${finalWords} слов из минимума ${targetMin}) — нужна дозапись.`
    );
  }
  return { ...first, prose };
}

// 3. Editor (Стилистический редактор)
export async function runEditor(
  book: Book,
  chapterContent: string,
  /** Номер главы: без него редактор не видит меток автора именно этой главы. */
  chapterNumber?: number,
  onToken?: TokenHandler,
  /** Маршрут модели этапа: он важнее маршрута «по агенту». */
  route?: CallRoute | null
): Promise<string> {
  const agent = getEffectiveAgentConfig('editor', book);
  // Промпт собирает тот же билдер, что и во внешнем чате: номер главы
  // приезжает аргументом, а не теряется по дороге (`[ЗАМЕЧАНИЯ АВТОРА…]`,
  // `[ТОЧКА ЗРЕНИЯ]`, `[ВЕТКА]`).
  const userPrompt = buildEditorUserPrompt(book, chapterContent, chapterNumber);

  const raw = await callWithFallback(
    resolveAgentSystemPrompt(agent, book),
    userPrompt,
    stageTemperature(agent, route),
    false,
    agent.name,
    onToken,
    agent.maxTokens,
    route ?? agentCallRoute(agent.id, book),
    book.id,
    STAGE_CALL
  );
  return sanitizeText(cleanGeneratedProse(raw), 'generate').text;
}

/** Массивы записей диффа; у каждой записи есть поле `sourceQuote`. */
const DIFF_RECORD_ARRAYS = [
  'charactersToCreate',
  'charactersToUpdate',
  'locationsToCreate',
  'locationsToUpdate',
  'itemsToCreate',
  'itemsToUpdate',
  'plotLinesToCreate',
  'plotLinesToUpdate',
] as const;

/** Результат конвейера проверки цитат: очищенный дифф + отброшенные записи. */
export interface EntityExtractionResult {
  diff: ExtractedEntityDiff;
  rejected: RejectedDiffRecord[];
}

/**
 * Полный ответ «Мира»: дифф канона и паспорт главы из того же ответа.
 *
 * Паспорт отделён от диффа намеренно: он необязателен, разбирается своим
 * `safeParse` и не может отменить канон. `null` — паспорт не пришёл (модель не
 * заполнила поля, настройка `metaAfterProse` выключена, свой промпт).
 */
export interface WorldExtractionResult extends EntityExtractionResult {
  meta: ChapterMeta | null;
  /** JSON был восстановлен из обрыва/хвоста — канон требует взгляда автора. */
  repaired: boolean;
}

/**
 * Разбор паспорта из ответа Хранителя мира — никогда не бросает.
 *
 * Поля терпимые (`ExtractedEntityDiffSchema`), поэтому кривой или отсутствующий
 * паспорт превращается в `null`, а дифф применяется как обычно. Пустой паспорт
 * (все поля пустые) — тоже `null`: записывать «пустое» в главу нельзя.
 */
export function readWorldPassport(diff: ExtractedEntityDiff): ChapterMeta | null {
  const source = diff as {
    chapterTitle?: string;
    chapterSummary?: string;
    continuationSuggestions?: string[];
  };
  try {
    const meta = normalizeChapterMeta({
      title: source.chapterTitle ?? '',
      summary: source.chapterSummary ?? '',
      suggestions: source.continuationSuggestions ?? [],
    });
    return meta.title || meta.summary || meta.suggestions.length > 0 ? meta : null;
  } catch {
    return null;
  }
}

/**
 * Код-проверка цитат Хранителя мира — единственная точка строгости.
 *
 * Правило перевёрнуто: нет дословной цитаты — нет изменения. Запись без
 * непустого `sourceQuote` или с цитатой, которой нет в тексте главы (после
 * нормализации регистра и пробелов), удаляется из диффа и попадает в `rejected`
 * с причиной. Автор увидит её отдельным блоком и сможет подтвердить вручную;
 * автоматически такой факт в Библию не попадает. Пустой дифф — валидный
 * успешный ответ: провенанс двигает применение, а не наличие записей.
 *
 * Строгость живёт здесь, а не в Zod: `min(1)` заставил бы ретраить весь этап и
 * после второго провала ронять «Мир» из-за одной забытой цитаты.
 */
export function enforceSourceQuotes(
  diff: ExtractedEntityDiff,
  chapterContent: string
): EntityExtractionResult {
  const result: ExtractedEntityDiff = { ...diff };
  const buckets = result as unknown as Record<string, unknown>;
  const rejected: RejectedDiffRecord[] = [];

  for (const key of DIFF_RECORD_ARRAYS) {
    const records = diff[key] as Array<Record<string, unknown>> | undefined;
    if (!Array.isArray(records)) continue;

    const survivors: Array<Record<string, unknown>> = [];
    for (const record of records) {
      const quote = String(record.sourceQuote ?? '').trim();
      const name = String(record.name ?? '');
      if (!quote) {
        rejected.push({ category: key, name, reason: 'missing-quote', record });
        continue;
      }
      if (!sourceQuoteMatches(quote, chapterContent)) {
        rejected.push({ category: key, name, reason: 'quote-not-found', record });
        continue;
      }
      survivors.push(record);
    }
    buckets[key] = survivors;
  }

  // Журнал ошибок здесь молчит намеренно: фильтр цитат — не сбой, а правило.
  // Факт «N записей не применены» живёт там, где автор его читает: диалог
  // «Обновление мира» (`entityRejected`) и журнал **прогона**
  // (`notifyRejectedQuotes` в `useContinuousGeneration`).
  return { diff: result, rejected };
}

/**
 * Один дешёвый запрос «верни точные цитаты» для rejected-записей.
 *
 * Работает только в API-контуре: в чате автор копирует `buildQuoteRepairPrompt`
 * сам. Любая ошибка ремонта не отменяет канон — записи остаются rejected.
 */
export async function repairRejectedQuotes(
  book: Book,
  chapterContent: string,
  diff: ExtractedEntityDiff,
  rejected: RejectedDiffRecord[],
  route?: CallRoute | null
): Promise<{ diff: ExtractedEntityDiff; rejected: RejectedDiffRecord[] }> {
  if (rejected.length === 0 || !shouldAutoRepairQuotes(route)) return { diff, rejected };

  try {
    const raw = await callWithFallback(
      QUOTE_REPAIR_SYSTEM_PROMPT,
      buildQuoteRepairPrompt(chapterContent, rejected),
      0.1,
      true,
      'Корректор цитат',
      undefined,
      1200,
      route ?? null,
      book.id,
      { reuseContext: false }
    );
    const repairs = parseQuoteRepairs(cleanJsonString(raw));
    if (repairs.length === 0) return { diff, rejected };
    const merged = applyQuoteRepairs(diff, rejected, repairs);
    return enforceSourceQuotes(merged, chapterContent);
  } catch (error: unknown) {
    if (isUserAbort(errorMessage(error, ''))) throw error;
    // Ремонт — попытка, а не обязательство: сбой не должен ронять «Мир».
    return { diff, rejected };
  }
}

// 4. Entity Extractor (Хранитель мира) — JSON + ретрай через общий хелпер
export async function runEntityExtractorDetailed(
  book: Book,
  chapterContent: string,
  chapterNumber?: number,
  /** Маршрут модели этапа: он важнее маршрута «по агенту». */
  route?: CallRoute | null,
  /** Непрерывный API-прогон: один авторемонт цитат вместо молчаливого отказа. */
  options?: { autoRepairQuotes?: boolean }
): Promise<WorldExtractionResult> {
  const agent = getEffectiveAgentConfig('entityExtractor', book);
  const userPrompt = buildEntityExtractorUserPrompt(book, chapterContent, chapterNumber);

  let repaired = false;
  const diff: ExtractedEntityDiff = await callJsonAgent({
    book,
    agent,
    userPrompt,
    schemaId: 'extractedEntityDiff',
    agentName: agent.name,
    route,
    onRaw: raw => {
      repaired = isJsonRepaired(raw);
    },
  });
  // Проверка цитат паспорт не трогает: она проходит по массивам записей диффа.
  let cleaned = enforceSourceQuotes(diff, chapterContent);
  if (options?.autoRepairQuotes && cleaned.rejected.length > 0) {
    cleaned = await repairRejectedQuotes(book, chapterContent, diff, cleaned.rejected, route);
  }
  return { ...cleaned, meta: readWorldPassport(diff), repaired };
}

/**
 * Хранитель мира для путей без диалога (актуализация Библии, ручной запуск
 * агента): возвращает только очищенный дифф. Отброшенные записи видны в
 * подробной версии — она нужна этапу «Мир» и диалогу изменений.
 */
export async function runEntityExtractor(
  book: Book,
  chapterContent: string,
  chapterNumber?: number,
  route?: CallRoute | null
): Promise<ExtractedEntityDiff> {
  const { diff } = await runEntityExtractorDetailed(book, chapterContent, chapterNumber, route);
  return diff;
}

// 5. Continuity Checker (Контролер непрерывности) — JSON (с ретраем)
export async function runContinuityChecker(
  book: Book,
  chapterContent: string,
  chapterNumber?: number,
  /** Маршрут модели этапа: он важнее маршрута «по агенту». */
  route?: CallRoute | null
): Promise<ContinuityCheckResult> {
  const { continuityStructural, continuityLlm } = useSettingsStore.getState();

  // Обе проверки выключены — этап **не выполнялся**. Возвращаем нейтральный
  // результат с флагом `skipped`: «100 % и текст согласуется с каноном» здесь
  // было бы ложью, а неотмеченный шаг книги приглашал бы повторить запуск.
  if (!continuityStructural && !continuityLlm) {
    return {
      hasIssues: false,
      score: 100,
      issues: [],
      positiveHighlights: [],
      skipped: true,
    };
  }

  // Локальная (детерминированная) проверка считается всегда, когда включена.
  const structural = continuityStructural
    ? runStructuralContinuity(book, chapterContent, chapterNumber)
    : null;

  // Экономичный режим: только локальная проверка, без вызова LLM.
  if (!continuityLlm) {
    return structural ?? { hasIssues: false, score: 100, issues: [], positiveHighlights: [] };
  }

  const agent = getEffectiveAgentConfig('continuityChecker', book);
  const userPrompt = buildContinuityCheckerUserPrompt(book, chapterContent, chapterNumber);

  try {
    const llm = await callJsonAgent({
      book,
      agent,
      userPrompt,
      schemaId: 'continuityCheck',
      agentName: agent.name,
      errorLabel: 'Ошибка проверки непрерывности',
      route,
    });
    return mergeContinuity(structural, llm);
  } catch (err: unknown) {
    if (isUserAbort(errorMessage(err, ''))) throw err;
    // Сбой ИИ-проверки не должен скрывать локальный результат, если он есть.
    if (structural) {
      console.warn(
        'ИИ-проверка непрерывности не удалась, показываю только локальный результат',
        err
      );
      return structural;
    }
    throw err instanceof Error
      ? err
      : new Error(`Ошибка проверки непрерывности: ${errorMessage(err, 'Невалидный JSON')}`);
  }
}

// 6. Beta Reader (Бета-читатель)
export async function runBetaReader(
  book: Book,
  chapterContent: string,
  onToken?: TokenHandler,
  /** Маршрут модели этапа: он важнее маршрута «по агенту». */
  route?: CallRoute | null
): Promise<string> {
  const agent = getEffectiveAgentConfig('betaReader', book);
  const userPrompt = buildBetaReaderUserPrompt(book, chapterContent);
  const raw = await callWithFallback(
    resolveAgentSystemPrompt(agent, book),
    userPrompt,
    stageTemperature(agent, route),
    false,
    agent.name,
    onToken,
    agent.maxTokens,
    route ?? agentCallRoute(agent.id, book),
    book.id,
    STAGE_CALL
  );
  return cleanGeneratedProse(raw);
}

// 7. Critic (Литературный критик) — JSON (с ретраем) + контекст Библии
export async function runCritic(
  book: Book,
  chapterContent: string,
  chapterNumber?: number,
  /** Маршрут модели этапа: он важнее маршрута «по агенту». */
  route?: CallRoute | null
): Promise<CritiqueResult> {
  const agent = getEffectiveAgentConfig('critic', book);
  const userPrompt = buildCriticUserPrompt(book, chapterContent, chapterNumber);

  try {
    return await callJsonAgent({
      book,
      agent,
      userPrompt,
      schemaId: 'critique',
      agentName: agent.name,
      errorLabel: 'Ошибка критика',
      route,
    });
  } catch (err: unknown) {
    if (isUserAbort(errorMessage(err, ''))) throw err;
    throw err instanceof Error ? err : new Error(`Ошибка критика: ${errorMessage(err, 'Невалидный JSON')}`);
  }
}
