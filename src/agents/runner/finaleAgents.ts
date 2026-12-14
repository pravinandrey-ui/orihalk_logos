/** Финализация книги: план завершения и аудит финала. */

import { Book, type GenerationChannel } from '../../types/book';
import type { SeriesContext } from '../../types/series';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { FINALE_MODE_LABELS, FinaleAuditResult, FinaleMode, FinalePlanResult, normalizeMaxOpenThreads } from '../../types/finale';
import {
  assessFinaleDistance,
  buildDeterministicFinalePlan,
  isFinaleWritten,
  mergeFinaleAudit,
  normalizeFinalePlan,
  runDeterministicFinaleAudit,
} from '../../utils/finaleControl';
import { CHAPTER_FORMS } from '../../utils/finaleControl';
import { countLabel } from '../../utils/pluralize';
import { buildFinaleContext } from '../../utils/finalePromptBlocks';
import { errorMessage } from '../../utils/jsonValue';
import { reportError } from '../../utils/errorReporter';
import { resolveMetaChannel } from '../../utils/metaChannel';
import { getSessionChannel } from '../../utils/launchChannel';
import { isModelDebugOn, probeModelLabel, queueProbe } from '../../utils/modelDebug';

import { callJsonAgent, cleanJsonString, isUserAbort } from './call';
import { getEffectiveAgentConfig } from './config';
import { FinaleAuditResultSchema, FinalePlanResultSchema } from '../schemas';

/* ------------------------------------------------------------------ */
/* Финализация книги: план завершения и аудит финала                   */
/* ------------------------------------------------------------------ */

/**
 * Канал финализатора и аудитора. Служебные агенты не этапы пайплайна, поэтому
 * канал решает `resolveMetaChannel`: явный «Внешний чат» прогона важнее
 * настройки по умолчанию, а `auto` сводится к ней же.
 */
export function finaleChannel(
  book: Book,
  manualChannel?: GenerationChannel | null
): 'api' | 'external' {
  return resolveMetaChannel(book, 'finalizer', manualChannel);
}

/**
 * ИИ-часть финализации недоступна под каналом «Внешний чат»: там весь прогон
 * идёт вручную, и служебные вызовы API не делаются — как и у остальных агентов.
 * Сам диалог при этом не тупик: промпт и разбор ответа живут в `metaChatTasks`.
 */
export function finaleLlmAllowed(book: Book): boolean {
  // Сессия рабочей зоны — часть решения, поэтому сторож спрашивает её тем же
  // чтением, что и входы: иначе «Чат» в строке действий не мешал бы скрытому
  // вызову API.
  return finaleChannel(book, getSessionChannel()) !== 'external';
}

/** ИИ-аудит доступен только при ключе, включённой настройке и канале API. */
export function finaleAuditLlmAllowed(book: Book): boolean {
  const { finaleLlm } = useSettingsStore.getState();
  return finaleLlm && finaleLlmAllowed(book);
}

/** Явный выбор канала в диалоге важнее провенанса книги. */
interface FinaleChannelOverride {
  channel?: 'api' | 'external';
  /** Позиция тома в серии: приходит из данных приложения, а не из книги. */
  series?: SeriesContext | null;
}

/** Человекочитаемая подпись режима финала для user-промпта. */
function finaleModeBlock(mode: FinaleMode, maxOpenThreads: number): string {
  return `[РЕЖИМ ФИНАЛА]\nТип финала: «${FINALE_MODE_LABELS[mode]}»; допустимо открытых линий: ${normalizeMaxOpenThreads(
    maxOpenThreads
  )}.`;
}

/**
 * Блок серии: без него финализатор не отличает финал тома от финала цикла и
 * закрывает сквозные арки в первом же томе (или оставляет их в последнем).
 * `isFinalVolume` приходит из данных приложения (`bookList`), а не угадывается
 * по названию или наличию `seriesId`.
 */
function seriesBlock(series?: SeriesContext | null): string {
  if (!series) return '';
  const next = series.nextTitle ? ` Следующий том — «${series.nextTitle}».` : '';
  return series.isFinalVolume
    ? `[СЕРИЯ]\nТом ${series.position} из ${series.total} — последний том серии, финальный том цикла. Сквозные линии серии (scope: series) закрываются здесь, вместе с локальными: не оставляй их открытыми и не делай задел на следующий том.`
    : `[СЕРИЯ]\nТом ${series.position} из ${series.total} — нефинальный том серии.${next} Сквозные линии серии (scope: series) не закрывай: они остаются открытыми до финального тома, даже в режиме «closed».`;
}

/**
 * User-промпт финализатора — один на API и внешний чат. Вынесен отдельно, чтобы
 * два канала не разошлись в тексте задания (иначе «одинаковый результат» — обещание).
 */
export function buildFinalePlanUserPrompt(
  book: Book,
  mode: FinaleMode,
  maxOpenThreads: number,
  series?: SeriesContext | null
): string {
  // Строка факта в задании — страховка, а не гарантия: гарантией остаётся
  // `normalizeFinalePlan`, который отбрасывает утверждение о завершённости на
  // незаписанной книге. Без строки модель просто не знает, что финал впереди.
  const distance = assessFinaleDistance(book);
  const factBlock = `[ФАКТ]\nНаписано ${distance.written} из ${distance.target} ${countLabel(
    distance.target,
    CHAPTER_FORMS
  )}. Не утверждай, что книга завершена, если это не так: план нужен именно тогда, когда финал впереди.`;
  const seriesInfo = seriesBlock(series);
  return `${buildFinaleContext(book, series)}\n\n---\n${seriesInfo ? `${seriesInfo}\n\n` : ''}${finaleModeBlock(
    mode,
    maxOpenThreads
  )}\n\n${factBlock}\n\nСоставь план завершения книги: какие линии закрыть и в каких главах. Верни JSON строго указанного формата.`;
}

/**
 * User-промпт аудитора. Локальный отчёт передаётся в задании: модель оценивает
 * логичность финала, а не пересчитывает факты, которые уже посчитаны детерминированно.
 */
export function buildFinaleAuditUserPrompt(
  book: Book,
  mode: FinaleMode,
  maxOpenThreads: number,
  deterministic: FinaleAuditResult = runDeterministicFinaleAudit(book, mode, maxOpenThreads),
  series?: SeriesContext | null
): string {
  const seriesInfo = seriesBlock(series);
  return `${buildFinaleContext(book, series)}\n\n---\n${seriesInfo ? `${seriesInfo}\n\n` : ''}${finaleModeBlock(
    mode,
    maxOpenThreads
  )}\n\n[ЛОКАЛЬНЫЙ ОТЧЁТ]\nОткрытых линий: ${deterministic.openThreads.length}; закрыто: ${
    deterministic.closedCount
  }; индекс целостности: ${deterministic.logicalScore}%.\n\nПроверь финал и верни JSON строго указанного формата.`;
}

/** Главы плана одной строкой на главу — текст поля пробы. */
function planChaptersText(plan: FinalePlanResult): string {
  if (plan.chapters.length === 0) return '—';
  return plan.chapters
    .map((chapter, index) => `${chapter.number || index + 1}. ${chapter.title || 'без названия'}`)
    .join('\n');
}

/** Оценки линий: имя — статус. */
function planThreadsText(plan: FinalePlanResult): string {
  if (plan.threads.length === 0) return '—';
  return plan.threads.map(thread => `${thread.name} — ${thread.status}`).join('\n');
}

/**
 * Проба финализатора: детерминированный план против ИИ-плана.
 *
 * `apply` пишет ИИ-план тем же действием книги, что кнопка «Применить план» в
 * диалоге финала, поэтому ручное применение пробы и обычный путь не расходятся.
 * Стор читается динамическим импортом: раннер не должен тянуть книгу на старте.
 */
function queueFinalePlanProbe(
  book: Book,
  deterministic: FinalePlanResult,
  aiPlan: FinalePlanResult
): void {
  queueProbe({
    agentId: 'finalizer',
    agentName: 'Финализатор',
    bookId: book.id,
    target: 'План завершения',
    targetKey: 'finale-plan',
    model: probeModelLabel('finalizer'),
    fields: [
      { label: 'Вердикт', before: deterministic.verdict || '—', after: aiPlan.verdict || '—' },
      {
        label: 'Предложенные главы',
        before: planChaptersText(deterministic),
        after: planChaptersText(aiPlan),
      },
      {
        label: 'Сюжетные линии',
        before: planThreadsText(deterministic),
        after: planThreadsText(aiPlan),
      },
    ],
    apply: async () => {
      const { useBookStore } = await import('../../stores/useBookStore');
      const store = useBookStore.getState();
      store.applyFinalePlan(aiPlan, { applyChapterChanges: true });
      store.updateFinaleConfig({ lastPlan: aiPlan });
    },
  });
}

/**
 * Мета-агент «Финализатор»: строит план завершения книги по факту (написанные
 * главы, статусы сюжетных линий) и замыслу. Один вызов на запуск.
 *
 * Полнота (`completeness`) — детерминированная метрика «план ↔ факт», а не
 * самооценка модели, поэтому переопределяется локальным расчётом. При ошибке
 * ИИ или недоступном канале возвращается детерминированный план — кнопка
 * «Предложить план завершения» всегда даёт результат.
 */
export async function runFinalizer(
  book: Book,
  mode: FinaleMode,
  maxOpenThreads: number,
  options: FinaleChannelOverride = {}
): Promise<FinalePlanResult> {
  // Фолбэк тоже нормализуется: его вердикт («все линии закрыты — финал можно
  // считать готовым») на книге без единой главы — такая же неправда, как ответ
  // модели. Один нормализатор на оба канала и на оба пути.
  const series = options.series ?? null;
  const fallback = normalizeFinalePlan(
    book,
    buildDeterministicFinalePlan(book, mode, maxOpenThreads, series),
    mode,
    maxOpenThreads,
    series
  );
  if ((options.channel ?? finaleChannel(book, getSessionChannel())) === 'external') return fallback;

  const agent = getEffectiveAgentConfig('finalizer', book);
  const userPrompt = buildFinalePlanUserPrompt(book, mode, maxOpenThreads, series);

  try {
    const parsed = await callJsonAgent({
      book,
      agent,
      userPrompt,
      schemaId: 'finalePlan',
      agentName: agent.name,
      errorLabel: 'Ошибка финализатора',
    });
    const aiPlan = normalizeFinalePlan(book, parsed, mode, maxOpenThreads, series);
    // Режим отладки: план не подменяет прогон, а ждёт решения в пробе. Пауза
    // финала при этом та же — новых пауз не появляется, вызывающий получает
    // детерминированный план, а ИИ-план лежит в очереди.
    if (isModelDebugOn('finalizer')) {
      queueFinalePlanProbe(book, fallback, aiPlan);
      return fallback;
    }
    return aiPlan;
  } catch (err: unknown) {
    if (isUserAbort(errorMessage(err, ''))) throw err;
    // Тост не нужен: диалог показывает детерминированный план — это валидный
    // результат, а не сбой. След остаётся в журнале ошибок.
    reportError(err, 'finale.plan', { silent: true });
    return fallback;
  }
}

/**
 * Мета-агент «Аудитор финала»: локальная детерминированная проверка статусов
 * линий всегда считается и сливается с ИИ-оценкой логичности финала через
 * `mergeFinaleAudit`. При выключенном `finaleLlm`, внешнем канале или сбое
 * ИИ-части возвращается только локальный отчёт — вызова LLM нет.
 */
export async function runFinaleAudit(
  book: Book,
  mode: FinaleMode,
  maxOpenThreads: number,
  options: FinaleChannelOverride = {}
): Promise<FinaleAuditResult> {
  const series = options.series ?? null;
  const deterministic = runDeterministicFinaleAudit(book, mode, maxOpenThreads, series);

  // ИИ-часть включается только когда финал написан: до него аудитор судит
  // книгу, которой ещё нет, и выдаёт критические замечания на пустом месте.
  if (!isFinaleWritten(book)) return deterministic;

  if ((options.channel ?? finaleChannel(book, getSessionChannel())) === 'external')
    return deterministic;
  if (!useSettingsStore.getState().finaleLlm) return deterministic;

  const agent = getEffectiveAgentConfig('finaleAuditor', book);
  const userPrompt = buildFinaleAuditUserPrompt(
    book,
    mode,
    maxOpenThreads,
    deterministic,
    series
  );

  try {
    const llm = await callJsonAgent({
      book,
      agent,
      userPrompt,
      schemaId: 'finaleAudit',
      agentName: agent.name,
      errorLabel: 'Ошибка аудита финала',
    });
    return mergeFinaleAudit(deterministic, llm);
  } catch (err: unknown) {
    if (isUserAbort(errorMessage(err, ''))) throw err;
    reportError(err, 'finale.audit', { silent: true });
    return deterministic;
  }
}

/** Разбор ответа финализатора из внешнего чата — та же схема и та же метрика. */
export function parseFinalePlanAnswer(
  raw: string,
  book: Book,
  mode: FinaleMode,
  maxOpenThreads: number,
  series?: SeriesContext | null
): FinalePlanResult | null {
  try {
    const parsed = FinalePlanResultSchema.parse(JSON.parse(cleanJsonString(raw)));
    // Чат-канал не добрее API-канала: один нормализатор на оба.
    return normalizeFinalePlan(book, parsed, mode, maxOpenThreads, series);
  } catch {
    return null;
  }
}

/** Разбор ответа аудитора из чата: локальная часть всегда пересчитывается сама. */
export function parseFinaleAuditAnswer(
  raw: string,
  book: Book,
  mode: FinaleMode,
  maxOpenThreads: number,
  series?: SeriesContext | null
): FinaleAuditResult | null {
  try {
    const deterministic = runDeterministicFinaleAudit(book, mode, maxOpenThreads, series);
    const llm = FinaleAuditResultSchema.parse(JSON.parse(cleanJsonString(raw)));
    return mergeFinaleAudit(deterministic, llm);
  } catch {
    return null;
  }
}
