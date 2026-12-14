/**
 * Детерминированная («локальная») логика финализации книги.
 *
 * Модуль не обращается к LLM: он считает открытые сюжетные линии, оценивает
 * полноту «план ↔ факт», решает, пора ли предложить финализацию в непрерывной
 * генерации, и собирает локальный отчёт аудита финала. ИИ-часть (финализатор,
 * смысловой аудит) живёт в `agents/runner/finaleAgents.ts` и сливается с этим
 * результатом через `mergeFinaleAudit` — как `runStructuralContinuity` +
 * `mergeContinuity`.
 */

import { Book } from '../types/book';
import type { SeriesContext } from '../types/series';
import { PlotLine, isPlotLineClosedStatus } from '../types/entities';
import {
  DEFAULT_EARLY_PLAN_RATIO,
  DEFAULT_MAX_OPEN_THREADS,
  FinaleApproachPhase,
  FinaleAuditResult,
  FinaleConfig,
  FinaleMode,
  FinalePlanResult,
  FinaleRisk,
  FinaleThreadAssessment,
  FinaleThreadVerdict,
  FINALE_MODE_LABELS,
  normalizeMaxOpenThreads,
} from '../types/finale';
import { countWrittenChapters } from './chapterVolume';
import { isMainlineChapter } from './narrativeGraph';
import { countLabel } from './pluralize';
import { normalizeKey } from './strings';
import { runStructuralContinuity } from './structuralContinuity';

/** Формы слова «глава» для счётчиков движения к финалу (общие с блоками промптов). */
export const CHAPTER_FORMS: [string, string, string] = ['глава', 'главы', 'глав'];

/** «Основная» линия: важность не «второстепенная» и не фоновая (`background` — из импорта). */
export function isMainLine(line: PlotLine): boolean {
  return !['minor', 'background'].includes(String(line.importance ?? ''));
}

/** Линия закрыта (resolved / abandoned). */
export function isClosedLine(line: PlotLine): boolean {
  return isPlotLineClosedStatus(line.status);
}

interface OpenThreads {
  main: PlotLine[];
  minor: PlotLine[];
  all: PlotLine[];
}

/**
 * Открытые сюжетные линии (`planned` / `in_progress`), разделённые по важности.
 * Линии без явной важности считаются основными: так ключевые арки из брифа
 * («Главный конфликт», «Финал и развязка») не теряются.
 */
export function collectOpenThreads(book: Book): OpenThreads {
  const lines = book.entities?.plotLines || [];
  const open = lines.filter(line => !isClosedLine(line));
  return splitOpenThreads(open);
}

/** Локальные открытые линии тома: сквозные (`scope: 'series'`) не считаются долгом. */
export function collectBookOpenThreads(book: Book): OpenThreads {
  return collectOpenThreadsByScope(book).book;
}

function splitOpenThreads(open: PlotLine[]): OpenThreads {
  return {
    main: open.filter(isMainLine),
    minor: open.filter(line => !isMainLine(line)),
    all: open,
  };
}

/** Слить локальные и сквозные линии: нужно только на финальном томе серии. */
function mergeOpenThreads(local: OpenThreads, series: OpenThreads): OpenThreads {
  const all = [...local.all, ...series.all];
  return {
    main: [...local.main, ...series.main],
    minor: [...local.minor, ...series.minor],
    all,
  };
}

/**
 * Сквозные арки закрываются только в финальном томе серии. В нефинальном томе
 * они — задел продолжения, а не долг этого финала.
 */
function closesSeriesArcs(series?: SeriesContext | null): boolean {
  return series?.isFinalVolume === true;
}

/** Открытые линии по масштабу: локальные (книга) и сквозные (серия). */
export function collectOpenThreadsByScope(book: Book): {
  book: OpenThreads;
  series: OpenThreads;
} {
  const lines = book.entities?.plotLines || [];
  const open = lines.filter(line => !isClosedLine(line));
  return {
    book: splitOpenThreads(open.filter(line => line.scope !== 'series')),
    series: splitOpenThreads(open.filter(line => line.scope === 'series')),
  };
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

/**
 * На чём основана полнота финала: на сюжетных линиях или (если их нет) на
 * написанных главах. Подпись в интерфейсе называет основание — иначе «100 %»
 * читалось бы как «финал соответствует замыслу» и на книге без единой главы.
 */
export function finaleCompletenessBasis(
  book: Book,
  series?: SeriesContext | null
): 'lines' | 'chapters' {
  const local = (book.entities?.plotLines || []).filter(
    line => line.scope !== 'series' || closesSeriesArcs(series)
  );
  return local.length === 0 ? 'chapters' : 'lines';
}

/**
 * Детерминированная полнота финала 0–100%.
 *
 * Линии есть — доля закрытых с учётом допуска открытых «крючков» (для режима
 * `closed` допуск нулевой). Линий нет — **доля написанных глав**: раньше здесь
 * возвращалось 100 %, и книга без единой написанной главы показывала полную
 * полноту, то есть «финал соответствует замыслу» на пустом месте.
 */
export function computeFinaleCompleteness(
  book: Book,
  mode: FinaleMode = 'closed',
  maxOpenThreads: number = DEFAULT_MAX_OPEN_THREADS,
  series?: SeriesContext | null
): number {
  // Полнота тома считается по локальным линиям; сквозные линии закрывает финал
  // серии. Но в финальном томе серии они становятся долгом этого тома.
  const lines = (book.entities?.plotLines || []).filter(
    line => line.scope !== 'series' || closesSeriesArcs(series)
  );
  if (lines.length === 0) {
    const distance = assessFinaleDistance(book);
    return clampPercent((distance.written / Math.max(1, distance.target)) * 100);
  }

  const closed = lines.filter(isClosedLine).length;
  if (mode === 'closed') return clampPercent((closed / lines.length) * 100);

  const allowance = normalizeMaxOpenThreads(maxOpenThreads);
  const openCount = lines.length - closed;
  const effectiveClosed = closed + Math.min(openCount, allowance);
  return clampPercent((effectiveClosed / lines.length) * 100);
}

/**
 * Утверждение о завершённости в тексте модели. Оно отбрасывается, если книга ещё
 * не написана: вердикт модели раньше попадал в интерфейс без проверки фактов — на
 * книге без глав финализатор печатал «все 32 главы уже написаны, план не
 * требуется».
 */
const COMPLETION_CLAIM =
  /(все\s+(?:\d+\s+)?глав\w*\s+(?:уже\s+)?написаны|финал\s+(?:уже\s+)?написан|книга\s+(?:уже\s+)?(?:завершена|закончена|готова)|план\s+не\s+(?:требуется|нужен))/i;

/**
 * Нормализация плана завершения — **одна** на API-путь и чат-путь.
 *
 * Что исправляет: вердикт модели больше не попадает в интерфейс без проверки
 * фактов. Пока финал не написан, вердикт начинается с факта «Написано W из T
 * глав — финал впереди», а утверждение о завершённости отбрасывается. Пустой план
 * (ни глав, ни сдвига их числа) помечается флагом `empty`, а `chapterCountDelta`
 * клампится так, чтобы цель не опускалась ниже написанного и ниже одной главы.
 *
 * Полнота пересчитывается локально (`computeFinaleCompleteness`) — модели здесь
 * верить нечему.
 */
export function normalizeFinalePlan(
  book: Book,
  plan: FinalePlanResult,
  mode: FinaleMode,
  maxOpenThreads: number = DEFAULT_MAX_OPEN_THREADS,
  seriesContext?: SeriesContext | null
): FinalePlanResult {
  const distance = assessFinaleDistance(book);
  const scoped = collectOpenThreadsByScope(book);
  const closeSeries = closesSeriesArcs(seriesContext);
  const open = closeSeries ? mergeOpenThreads(scoped.book, scoped.series) : scoped.book;
  const reservedSeries = closeSeries ? 0 : scoped.series.all.length;
  const completeness = computeFinaleCompleteness(book, mode, maxOpenThreads, seriesContext);

  const reserved =
    reservedSeries > 0
      ? ` Сквозных линий серии (оставить открытыми): ${reservedSeries}.`
      : closeSeries && scoped.series.all.length > 0
        ? ` Сквозных линий серии: ${scoped.series.all.length} — закрыть в этом последнем томе.`
        : '';
  const deterministicVerdict =
    open.all.length > 0
      ? `Открытых ${closeSeries ? '' : 'локальных '}линий: ${open.all.length} (из них основных: ${open.main.length}) — их закрывает план завершения.${reserved}`
      : `Локальных линий нет.${reserved || ' Сюжетных линий в книге нет — план завершения строится по главам.'}`;

  const modelVerdict = (plan.verdict || '').trim();
  const finaleWritten = distance.reached;
  const factLine = `Написано ${distance.written} из ${distance.target} ${countLabel(
    distance.target,
    CHAPTER_FORMS
  )} — финал впереди.`;

  // Написанный финал — вердикт модели сохраняется: проверять больше нечего.
  // Незаписанный — факт идёт первым, а «всё написано» отбрасывается целиком.
  const verdict = finaleWritten
    ? modelVerdict || deterministicVerdict
    : `${factLine} ${
        modelVerdict && !COMPLETION_CLAIM.test(modelVerdict) ? modelVerdict : deterministicVerdict
      }`.trim();

  const chapters = plan.chapters ?? [];
  const empty = chapters.length === 0 && (plan.chapterCountDelta ?? 0) === 0 && !finaleWritten;

  const suggestions = [...(plan.suggestions ?? [])];
  if (empty) {
    suggestions.unshift(
      'План не предложен: модель не назвала ни одной главы завершения. Составьте план заново или в чате.'
    );
  }

  // Цель книги не может опуститься ниже написанного и ниже одной главы: иначе
  // «сократить» урезало бы уже написанные главы.
  const chapterCount = book.chapters.length;
  const minTarget = Math.max(1, distance.written);
  const floorDelta = Math.min(0, minTarget - chapterCount);
  const chapterCountDelta = Math.max(plan.chapterCountDelta ?? 0, floorDelta);

  const threads =
    (plan.threads?.length ?? 0) > 0
      ? plan.threads
      : buildDeterministicFinalePlan(book, mode, maxOpenThreads, seriesContext).threads;

  return {
    ...plan,
    mode,
    completeness,
    verdict,
    suggestions,
    // Модель может не знать про скоуп серии: открытую сквозную арку в
    // нефинальном томе возвращаем в «намеренно открытую», а не «к закрытию».
    threads: threads.map(thread => {
      const line = (book.entities?.plotLines ?? []).find(
        item => normalizeKey(item.name) === normalizeKey(thread.name)
      );
      if (!line || line.scope !== 'series' || isClosedLine(line)) return thread;
      if (!closeSeries) {
        if (thread.verdict === 'intentionally_open') return thread;
        return {
          ...thread,
          verdict: 'intentionally_open' as const,
          note: thread.note || 'Сквозная арка серии остаётся открытой до финального тома.',
        };
      }
      // В последнем томе при «closed» сквозная арка — такой же долг, как локальная.
      if (mode === 'closed' && thread.verdict !== 'to_close') {
        return {
          ...thread,
          verdict: 'to_close' as const,
          note: thread.note || 'Финальный том серии: сквозную арку нужно закрыть здесь.',
        };
      }
      return thread;
    }),
    chapters,
    chapterCountDelta,
    empty,
  };
}

/**
 * Целевое число глав для контроля финала: из `generationConfig`, иначе — по
 * фактическому числу глав книги (книга без настроек считается законченной в
 * текущем объёме). Никогда не бросает.
 */
function resolveFinaleTarget(book: Book): number {
  const raw = book.generationConfig?.targetChapterCount;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return Math.round(raw);
  // Фолбэк — по основной линии: варианты веток — не «ещё одна глава к финалу»,
  // иначе одна и та же история считала бы себя длиннее, чем она есть.
  return Math.max(1, book.chapters.filter(isMainlineChapter).length);
}

/** «Где мы относительно финала»: цель книги, написанные главы и остаток. */
export interface FinaleDistance {
  /** Целевое число глав книги. */
  target: number;
  /** Глав с непустым текстом. */
  written: number;
  /** Сколько глав осталось написать до финала (`max(0, target − written)`). */
  remaining: number;
  /** Финал уже написан (написано ≥ цели). */
  reached: boolean;
}

/**
 * Сквозной счётчик движения к финалу. «Написано» — главы с текстом: план без
 * текста пользователю ещё предстоит написать, поэтому он не приближает финал.
 */
export function assessFinaleDistance(book: Book): FinaleDistance {
  const target = resolveFinaleTarget(book);
  const written = countWrittenChapters(book);
  return {
    target,
    written,
    remaining: Math.max(0, target - written),
    reached: written >= target,
  };
}

/**
 * Строка-счётчик для карточки «Арки и финал» и диалогов. До финала —
 * «До финала осталось 4 главы», после — «Финал написан: 12 из 12 глав»
 * (или «Финал пройден», если написанных глав больше цели).
 */
export function formatFinaleDistance(distance: FinaleDistance): string {
  if (distance.reached) {
    const prefix = distance.written === distance.target ? 'Финал написан' : 'Финал пройден';
    return `${prefix}: ${distance.written} из ${countLabel(distance.target, CHAPTER_FORMS)}`;
  }
  return `До финала осталось ${countLabel(distance.remaining, CHAPTER_FORMS)}`;
}

/** План прогона: размер прогона отделён от целевого числа глав книги. */
interface RunPlan {
  /** Остаток до финала на момент запуска. */
  remaining: number;
  /** Запрос больше остатка: книга расширится и финал сместится. */
  overrun: boolean;
  /** Новая цель книги, если запрос выходит за финал (`null` — цель не меняется). */
  extendTargetTo: number | null;
  /** Сколько глав запрошено сгенерировать. */
  requested: number;
  /** Целевое число глав книги до запуска. */
  target: number;
  /** Глав с текстом до запуска. */
  written: number;
}

/**
 * Единая арифметика размера прогона: `chaptersToGenerate` — это *сколько глав
 * сгенерировать*, а не целевое число глав книги (`targetChapterCount`). При
 * превышении остатка до финала книга расширяется — цель двигается вместе с
 * прогоном, иначе финализация сработала бы через одну главу от старой цели.
 */
export function resolveRunPlan(
  book: Book,
  options: { startNumber: number; chaptersToGenerate: number }
): RunPlan {
  const distance = assessFinaleDistance(book);
  const requested = Math.max(
    1,
    Number.isFinite(options.chaptersToGenerate) ? Math.round(options.chaptersToGenerate) : 1
  );
  const startNumber = Math.max(
    1,
    Number.isFinite(options.startNumber) ? Math.round(options.startNumber) : 1
  );
  // Прогон расширяет книгу только если реально доходит за финальную главу:
  // старт раньше фронта (перезапись готовых глав) цели не двигает.
  const lastChapter = startNumber + requested - 1;
  const overrun = requested > distance.remaining && lastChapter > distance.target;
  return {
    remaining: distance.remaining,
    overrun,
    extendTargetTo: overrun ? lastChapter : null,
    requested,
    target: distance.target,
    written: distance.written,
  };
}

/** Финал написан: гейт ИИ-аудита и сигнал «книгу можно закрывать». */
export function isFinaleWritten(book: Book): boolean {
  return assessFinaleDistance(book).reached;
}

interface FinaleApproach {
  /** Фаза подхода к финалу: `null` — ещё рано (или закрывать нечего). */
  phase: FinaleApproachPhase | null;
  /** Жёсткая фаза: прогон останавливается и предлагает план завершения. */
  shouldFinalize: boolean;
  /** Мягкая фаза: пора вшить закрытия. Прогон **не** останавливается. */
  early: boolean;
  remainingPlanned: number;
  openMainThreads: number;
  /** Причина жёсткой паузы (пустая строка, если паузы нет). */
  reason: string;
}

/** Доля написанного с защитой от мусора в конфиге книги. */
function resolveEarlyPlanRatio(book: Book | null | undefined): number {
  const raw = book?.finaleConfig?.earlyPlanRatio;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return DEFAULT_EARLY_PLAN_RATIO;
  return Math.min(0.95, Math.max(0.1, raw));
}

/**
 * Две фазы авто-контроля финала:
 *  - `early` — написано не меньше `earlyPlanRatio` цели, есть открытые основные
 *    линии и план ещё не вшит: мягкий сигнал «пора вшить закрытия». Прогон
 *    продолжается — иначе работа встала бы на середине книги;
 *  - `finale` — написана пред-финальная глава (написано ≥ `target − 1`): жёсткая
 *    пауза с предложением плана, как раньше.
 *
 * Требование «текст главы уже существует» — инвариант обеих фаз: до текста
 * финализатор и аудитор видели бы книгу, которой ещё нет.
 */
export function assessFinaleApproach(book: Book, chapterNumber: number): FinaleApproach {
  const distance = assessFinaleDistance(book);
  const { main } = collectOpenThreads(book);
  const openMainThreads = main.length;
  const remainingPlanned = Math.max(0, distance.target - chapterNumber);
  const chapterText = (book.chapters.find(ch => ch.number === chapterNumber)?.content || '').trim();
  const hasText = chapterText.length > 0;
  const share = distance.target > 0 ? distance.written / distance.target : 0;

  // Цель достигнута и последняя глава уже написана: план завершения больше не
  // нужен. Без этого финализатор повторно открывался после главы 16, хотя
  // финальная глава уже была на месте.
  const targetReached = distance.target > 0 && distance.written >= distance.target;
  const phase: FinaleApproachPhase | null =
    targetReached || openMainThreads === 0 || !hasText
      ? null
      : distance.written >= distance.target - 1
        ? 'finale'
        : !book.finaleConfig?.earlyPlanDone && share >= resolveEarlyPlanRatio(book)
          ? 'early'
          : null;

  const shouldFinalize = phase === 'finale';
  const reason = shouldFinalize
    ? `Глава ${chapterNumber} написана. Открытых основных линий: ${openMainThreads}. Прогон у пред-финальной главы ${distance.written} из ${distance.target} — составьте план завершения, финальная глава закроет линии.`
    : '';

  return {
    phase,
    shouldFinalize,
    early: phase === 'early',
    remainingPlanned,
    openMainThreads,
    reason,
  };
}

/**
 * Вердикт по линии для режима финала: уже закрыта / к закрытию / намеренно
 * открыта. Сквозная арка вне финального тома всегда «намеренно открыта»: её
 * закрывает финал серии, а не финал этого тома.
 */
function verdictForLine(
  line: PlotLine,
  mode: FinaleMode,
  closeSeries = false
): FinaleThreadVerdict {
  if (isClosedLine(line)) return 'resolved';
  if (line.scope === 'series' && !closeSeries) return 'intentionally_open';
  if (isMainLine(line)) return 'to_close';
  // Второстепенную линию можно намеренно оставить открытой в «гибридном» финале.
  return mode === 'closed' ? 'to_close' : 'intentionally_open';
}

function assessmentForLine(
  line: PlotLine,
  mode: FinaleMode,
  closeSeries = false,
  note = ''
): FinaleThreadAssessment {
  return {
    name: line.name,
    status: line.status,
    verdict: verdictForLine(line, mode, closeSeries),
    resolutionChapter: line.resolutionChapter,
    resolutionSummary: line.resolutionSummary,
    note,
  };
}

/**
 * Детерминированный план завершения — фолбэк финализатора, когда ИИ-вызов
 * недоступен (нет ключа, внешний канал, невалидный JSON). Возвращает оценку
 * линий и счётчик открытых, но без предложений по главам.
 */
export function buildDeterministicFinalePlan(
  book: Book,
  mode: FinaleMode,
  maxOpenThreads: number = DEFAULT_MAX_OPEN_THREADS,
  series?: SeriesContext | null
): FinalePlanResult {
  const lines = book.entities?.plotLines || [];
  const scoped = collectOpenThreadsByScope(book);
  const closeSeries = closesSeriesArcs(series);
  const { all, main } = closeSeries
    ? mergeOpenThreads(scoped.book, scoped.series)
    : scoped.book;
  const reservedSeries = closeSeries ? 0 : scoped.series.all.length;
  const completeness = computeFinaleCompleteness(book, mode, maxOpenThreads, series);

  const seriesNote =
    reservedSeries > 0
      ? ` Сквозные линии серии (${reservedSeries}) остаются открытыми до финального тома.`
      : '';
  const verdict =
    all.length === 0
      ? `Все линии тома закрыты — финал можно считать готовым.${seriesNote}`
      : `Открытых линий: ${all.length} (из них основных: ${main.length}). Требуется план завершения.${seriesNote}`;

  const suggestions: string[] = [];
  if (all.length > 0) {
    suggestions.push(`Закрыть ${main.length} основных линий в завершающих главах.`);
    suggestions.push(
      `Допуск открытых крючков для режима «${FINALE_MODE_LABELS[mode]}» — ${normalizeMaxOpenThreads(maxOpenThreads)}.`
    );
  }
  if (reservedSeries > 0) {
    suggestions.push(
      `Сквозные линии серии (${reservedSeries}) не закрывать: их закроет финальный том серии.`
    );
  }

  return {
    mode,
    completeness,
    verdict,
    suggestions,
    threads: lines.map(line => assessmentForLine(line, mode, closeSeries)),
    chapters: [],
    chapterCountDelta: 0,
  };
}

/** Детерминированный риск по открытой линии (без ИИ). */
function openThreadRisk(line: PlotLine, isMain: boolean, mode: FinaleMode): FinaleRisk {
  return {
    severity: isMain ? 'warning' : 'info',
    issue: `Линия «${line.name}» не завершена к финалу`,
    entityName: line.name,
    explanation: `Статус «${line.status}» при типе финала «${FINALE_MODE_LABELS[mode]}».`,
    suggestion: `Закройте линию (resolved) или отметьте её как намеренно открытую.`,
    source: 'local',
  };
}

/**
 * Локальный отчёт аудита финала, без LLM:
 *  - незакрытые линии к последней главе (risk `warning` для основных, `info` для второстепенных);
 *  - незакрытая линия «Финал и развязка» — критический риск;
 *  - активная линия, все участники которой выбыли (переиспользуем `runStructuralContinuity`).
 *
 * `passed` требует отсутствия критических рисков и открытых основных линий сверх
 * допуска режима (для `closed` допуск нулевой).
 */
export function runDeterministicFinaleAudit(
  book: Book,
  mode: FinaleMode,
  maxOpenThreads: number = DEFAULT_MAX_OPEN_THREADS,
  series?: SeriesContext | null
): FinaleAuditResult {
  const lines = book.entities?.plotLines || [];
  const closedCount = lines.filter(isClosedLine).length;
  const scoped = collectOpenThreadsByScope(book);
  const closeSeries = closesSeriesArcs(series);
  // В нефинальном томе открытые сквозные арки — не риск: их закроет финал серии.
  const open = closeSeries ? mergeOpenThreads(scoped.book, scoped.series) : scoped.book;
  const lastChapter = book.chapters.reduce((max, ch) => Math.max(max, ch.number || 0), 0);
  // До финала открытая линия финала — не дефект, а план: финальная глава её
  // закроет. Критическим риск становится только после написания финала.
  const distance = assessFinaleDistance(book);
  const finaleAhead = !distance.reached;

  const risks: FinaleRisk[] = [];
  const seen = new Set<string>();
  const pushRisk = (risk: FinaleRisk) => {
    const key = `${normalizeKey(risk.entityName || '')}#${normalizeKey(risk.issue)}`;
    if (seen.has(key)) return;
    seen.add(key);
    risks.push(risk);
  };

  for (const line of open.all) {
    const isMain = isMainLine(line);
    pushRisk(openThreadRisk(line, isMain, mode));
    if (/финал|развязк/i.test(line.name)) {
      pushRisk(
        finaleAhead
          ? {
              severity: 'warning',
              issue: `Линия финала «${line.name}» ещё открыта`,
              entityName: line.name,
              explanation: `Финал впереди: написано ${distance.written} из ${distance.target} глав, сейчас открыто глав до главы ${lastChapter}.`,
              suggestion: `Закроется по плану в главе ${distance.target}; до финала осталось ${countLabel(
                distance.remaining,
                CHAPTER_FORMS
              )}.`,
              source: 'local',
            }
          : {
              severity: 'critical',
              issue: `Линия финала «${line.name}» не закрыта`,
              entityName: line.name,
              explanation: `Ключевая линия финала остаётся открытой на главе ${lastChapter}.`,
              suggestion: 'Закройте финальную линию в завершающих главах.',
              source: 'local',
            }
      );
    }
  }

  // Провенанс закрытия: «закрыта в тексте» должно быть проверяемо.
  //  - `resolved` без главы закрытия — предупреждение: закрытие не подтверждено
  //    текстом (ручная отметка, импорт, старая книга);
  //  - `resolved` без «как закрыта» — информация: закрытие состоялось, детали
  //    потеряны (легальное состояние старых книг, а не дефект);
  //  - `abandoned` без причины — предупреждение: крючок без объяснения читателю
  //    неотличим от забытой арки.
  for (const line of lines) {
    if (!isClosedLine(line)) continue;
    const hasChapter =
      typeof line.resolutionChapter === 'number' && line.resolutionChapter > 0;
    const summary = (line.resolutionSummary || '').trim();
    if (line.status === 'resolved' && !hasChapter) {
      pushRisk({
        severity: 'warning',
        issue: `Линия «${line.name}» закрыта без главы закрытия`,
        entityName: line.name,
        explanation: 'Статус «resolved» без номера главы: закрытие не подтверждено текстом.',
        suggestion: 'Прогоните этап «Мир» по главе с развязкой — он запишет главу закрытия и «как закрыта».',
        source: 'local',
      });
    }
    if (!summary) {
      pushRisk(
        line.status === 'resolved'
          ? {
              severity: 'info',
              issue: `Линия «${line.name}» закрыта, но неизвестно как`,
              entityName: line.name,
              explanation: 'Развязка зафиксирована, описания закрытия нет — у старых книг это нормально.',
              suggestion: 'Описание появится, когда главу с развязкой прогонит Хранитель мира.',
              source: 'local',
            }
          : {
              severity: 'warning',
              issue: `Крючок «${line.name}» оставлен без причины`,
              entityName: line.name,
              explanation: 'Линия помечена как оставленная открытой, но причина не записана.',
              suggestion: 'Укажите причину: «Оставить крючком» в аудите финала просит объяснение.',
              source: 'local',
            }
      );
    }
  }

  // Активная линия, все участники которой выбыли: переиспользуем локальную проверку.
  const structural = runStructuralContinuity(book);
  const plotNames = new Set(lines.map(line => normalizeKey(line.name)));
  for (const issue of structural.issues) {
    if (!issue.entityName || !plotNames.has(normalizeKey(issue.entityName))) continue;
    pushRisk({
      severity: issue.severity,
      issue: issue.issue,
      entityName: issue.entityName,
      explanation: issue.explanation,
      suggestion: issue.suggestion,
      source: 'local',
    });
  }

  let logicalScore = 100;
  for (const risk of risks) {
    if (risk.severity === 'critical') logicalScore -= 20;
    else if (risk.severity === 'warning') logicalScore -= 8;
    else logicalScore -= 3;
  }
  logicalScore = clampPercent(logicalScore);

  const openThreads = open.all.map(line => assessmentForLine(line, mode, closeSeries));
  const hasCritical = risks.some(risk => risk.severity === 'critical');
  const allowance = mode === 'closed' ? 0 : normalizeMaxOpenThreads(maxOpenThreads);

  // «Закрытый» финал требует отсутствия открытых линий вообще; «открытый» и
  // «гибридный» требуют закрытых основных арок и не более `allowance` крючков.
  const passed =
    !hasCritical &&
    open.main.length === 0 &&
    (mode === 'closed' ? open.all.length === 0 : open.all.length <= allowance);

  const verdict = passed
    ? 'Финал целостен: все ключевые линии закрыты, критических рисков нет.'
    : finaleAhead
      ? `Финал впереди: написано ${distance.written} из ${distance.target} глав, до финала осталось ${countLabel(
          distance.remaining,
          CHAPTER_FORMS
        )}; открытых основных линий — ${open.main.length}, всего открыто — ${open.all.length} (допуск ${allowance}).`
      : `Финал требует доработки: открытых основных линий — ${open.main.length}, всего открыто — ${open.all.length} (допуск ${allowance}).`;

  return { closedCount, openThreads, risks, logicalScore, verdict, passed };
}

/**
 * Сливает локальный отчёт аудита с ИИ-оценкой: дедуп рисков по имени и тексту,
 * `logicalScore` — минимум из оценок, `passed` — только если оба прохода согласны
 * и среди объединённых рисков нет критических (по образцу `mergeContinuity`).
 */
export function mergeFinaleAudit(
  deterministic: FinaleAuditResult,
  llm: FinaleAuditResult | null
): FinaleAuditResult {
  if (!llm) return deterministic;

  const llmRisks = (llm.risks || []).map(risk => ({
    ...risk,
    source: risk.source ?? ('llm' as const),
  }));

  const seen = new Set<string>();
  const merged: FinaleRisk[] = [];
  for (const risk of [...(deterministic.risks || []), ...llmRisks]) {
    const key = `${normalizeKey(risk.entityName || '')}#${normalizeKey(risk.issue)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(risk);
  }

  const threadSeen = new Set<string>();
  const openThreads: FinaleThreadAssessment[] = [];
  for (const thread of [...(deterministic.openThreads || []), ...(llm.openThreads || [])]) {
    const key = normalizeKey(thread.name);
    if (!key || threadSeen.has(key)) continue;
    threadSeen.add(key);
    openThreads.push(thread);
  }

  const hasCritical = merged.some(risk => risk.severity === 'critical');
  const llmCritical = llmRisks.some(risk => risk.severity === 'critical');
  const passed = deterministic.passed && llm.passed && !hasCritical && !llmCritical;

  return {
    closedCount: Math.max(deterministic.closedCount, llm.closedCount),
    openThreads,
    risks: merged,
    logicalScore: Math.min(deterministic.logicalScore, llm.logicalScore),
    verdict: llm.verdict?.trim() ? llm.verdict : deterministic.verdict,
    passed,
  };
}

/** Нормализует конфиг финала книги: дефолты для отсутствующих полей. */
export function resolveFinaleConfig(book: Book | null | undefined): Required<
  Pick<FinaleConfig, 'mode' | 'maxOpenThreads' | 'autoFinalize' | 'earlyPlanRatio'>
> &
  Pick<FinaleConfig, 'lastPlan' | 'earlyPlanDone'> {
  return {
    mode: book?.finaleConfig?.mode ?? 'closed',
    maxOpenThreads: normalizeMaxOpenThreads(
      book?.finaleConfig?.maxOpenThreads ?? DEFAULT_MAX_OPEN_THREADS
    ),
    autoFinalize: book?.finaleConfig?.autoFinalize !== false,
    earlyPlanRatio: resolveEarlyPlanRatio(book),
    earlyPlanDone: book?.finaleConfig?.earlyPlanDone === true,
    lastPlan: book?.finaleConfig?.lastPlan,
  };
}
