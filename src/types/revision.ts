import type { CritiqueResult } from './agent';
import { ExtractedEntityDiff } from './agent';
import { isPlotLineClosedStatus } from './entities';
import type { RevisionPatch } from '../utils/patchApplier';
import type { RevisionBudgetReport } from '../utils/revisionBudget';
import type { RevisionIntegrityReport } from '../utils/revisionIntegrity';
import type { ProseQualityDelta } from '../utils/proseQuality/compare';

/**
 * «Паспорт правок»: набор выбранных пользователем замечаний и предложений,
 * который передаётся в агента-ревизора (Reviser). Любой блок может быть пустым.
 */
export interface RevisionBrief {
  /** Слабые места / зоны роста от критика. */
  weaknesses: string[];
  /** Конкретные практические рекомендации. */
  suggestions: string[];
  /** Проблемы непрерывности (провисевшие сюжетные/фактологические узлы). */
  continuityIssues: string[];
  /**
   * Невыполненные обязательства плана главы: что глава обязана была сделать и не
   * сделала (`CritiqueResult.planCompliance`).
   *
   * Отдельный блок, а не «ещё одни weaknesses»: у план-дыры другой адрес — она
   * лечится дописыванием сцены, а слабое место критика — правкой фразы. И в
   * матрице приоритетов план стоит выше драматургии: сначала «глава не сделала
   * своего», потом «сделала некрасиво».
   */
  planGaps: string[];
  /** Замечания бета-читателя (только дефекты, без похвалы). */
  betaPoints: string[];
  /**
   * Замечания автора к стилю главы. **Поле без писателей.**
   *
   * Авторские цитаты приходят ревизору один раз — блоком
   * `[ЗАМЕЧАНИЯ АВТОРА К ЭТОЙ ГЛАВЕ]` (`utils/styleFeedback.buildStyleFeedbackBlock`),
   * который собирает сам сборщик этапа из `Chapter.styleFeedback`. Дублировать их
   * ещё и паспортом значило посылать один факт трижды (блок стиля + паспорт +
   * сводка) и получать расхождения. Поле оставлено ради стабильности типа и
   * чат-паритета; в промпт оно не попадает.
   */
  styleNotes: string[];
}

export function emptyRevisionBrief(): RevisionBrief {
  return {
    weaknesses: [],
    suggestions: [],
    continuityIssues: [],
    planGaps: [],
    betaPoints: [],
    styleNotes: [],
  };
}

export function isRevisionBriefEmpty(brief: RevisionBrief): boolean {
  return (
    brief.weaknesses.length === 0 &&
    brief.suggestions.length === 0 &&
    brief.continuityIssues.length === 0 &&
    (brief.planGaps || []).length === 0 &&
    brief.betaPoints.length === 0 &&
    (brief.styleNotes || []).length === 0
  );
}

/**
 * Важность замечания или правки.
 *
 * P0 — факт/непрерывность ломается; P1 — смысл или логика сцены; P2 — стиль,
 * темп, образность; P3 — вкус и «можно было бы». По умолчанию работаем только с
 * P0/P1: это и есть режим 20/80, где 20% проверок дают 80% результата.
 */
export type RevisionImpact = 'P0' | 'P1' | 'P2' | 'P3';

/** Насколько замечание опирается на текст: факт, вывод или догадка. */
export type RevisionConfidence = 'high' | 'medium' | 'low';

/** Группа паспорта, из которой пришло замечание. */
export type RevisionRemarkGroup =
  | 'continuityIssues'
  | 'planGaps'
  | 'weaknesses'
  | 'suggestions'
  | 'betaPoints';

/** Замечание с триажем — вход выбора «что вообще править». */
export interface TriagedRemark {
  /** Стабильный ключ `group:index` — по нему хранится выбор автора. */
  id: string;
  group: RevisionRemarkGroup;
  index: number;
  text: string;
  impact: RevisionImpact;
  confidence: RevisionConfidence;
  /** Почему выставлен уровень: автор видит основание, а не только ярлык. */
  why: string;
}

/** Патч ревизии с триажем — вход выборочного применения (вариант C). */
export interface TriagedPatch {
  index: number;
  patch: RevisionPatch;
  impact: RevisionImpact;
  confidence: RevisionConfidence;
  why: string;
}

/**
 * A/B/C-выбор после ревизии: оригинал, ревизия целиком или выборочные патчи.
 * `null` — автор ещё не решил.
 */
export type RevisionChoice = 'original' | 'revision' | 'selected';

/** Источник замечаний для доли принятых: критик, бета, план или непрерывность. */
export type RevisionRemarkAgent = 'critic' | 'beta' | 'plan' | 'continuity';

/** Сколько замечаний агент предложил и сколько автор взял в ревизию. */
export interface RevisionRemarkStats {
  offered: number;
  accepted: number;
}

/** Разбивка полезности по источникам замечаний. */
export type RevisionRemarkBreakdown = Partial<
  Record<RevisionRemarkAgent, RevisionRemarkStats>
>;

/**
 * Данные диалога сравнения ревизии. Живут в сессии прогона (`useRunStore`), а не
 * в книге: сравнение — решение автора, а не свойство текста.
 */
export interface RevisionReviewState {
  /** Книга, к которой относится решение: стейт сессионный и не должен всплыть в другой. */
  bookId: string;
  chapterId: string;
  chapterTitle: string;
  originalText: string;
  revisedText: string;
  /** Оценки критика отсутствуют, если гейт качества ревизии выключен. */
  before?: CritiqueResult;
  after?: CritiqueResult;
  /** Счётчики правок и признак полной перегенерации. */
  stats?: {
    patches: number;
    applied: number;
    failed: number;
    truncated: boolean;
    fullRewrite: boolean;
  };
  /** Применённые патчи: по ним строится вариант C — выборочное применение. */
  patches?: RevisionPatch[];
  /** Проверка целостности: P1-предупреждения показываются до принятия. */
  integrity?: RevisionIntegrityReport;
  /**
   * P0-нарушение целостности: обычное принятие заблокировано, автор может
   * применить текст только через явное подтверждение с записью в журнал.
   */
  integrityBlocked?: boolean;
  /** Бюджет ревизии: превышение объясняет, почему ответ стал предложением. */
  budget?: RevisionBudgetReport;
  /** Полезность замечаний, отмеченных автором для этой ревизии. */
  remarks?: RevisionRemarkBreakdown;
  /** Детерминированные симптомы прозы «до/после»: сравнения, сенсорика, клише. */
  prose?: ProseQualityDelta;
  /**
   * Паспорт правок, по которому сделана ревизия. Нужен «Переписать целиком»
   * после перемонтирования рабочей зоны: ref хука к этому моменту пуст.
   */
  passport?: string;
}

/**
 * Лимиты групп паспорта. Паспорт — инструкция, а не отчёт: 30 пунктов модель
 * выполнит «в среднем нигде». Числа объявлены здесь, потому что это свойство
 * формата паспорта, а не вклад конкретного агента.
 */
export const BRIEF_MAX_CANON = 6;
export const BRIEF_MAX_PLAN = 4;
export const BRIEF_MAX_DRAMA = 6;
export const BRIEF_MAX_BETA = 4;

/**
 * Тот же лимит, что применит `buildRevisionSummary`, но **до** отправки:
 * интерфейс должен показывать, сколько замечаний реально уйдёт в промпт, а не
 * сколько галочек наставлено. Иначе «Передать 8» превращалось в «модель
 * получила 4» без единого слова.
 */
export function capRevisionBrief(brief: RevisionBrief): RevisionBrief {
  const seen = new Set<string>();
  // Дедуп в том же порядке приоритета, что и `buildRevisionSummary`: первый
  // блок важнее, повтор из нижнего блока не съедает место в лимите.
  const take = (items: string[], limit: number): string[] => {
    const out: string[] = [];
    for (const item of items) {
      const key = normalizeForDedup(item);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(item);
      if (out.length >= limit) break;
    }
    return out;
  };
  return {
    ...brief,
    continuityIssues: take(brief.continuityIssues, BRIEF_MAX_CANON),
    planGaps: take(brief.planGaps, BRIEF_MAX_PLAN),
    weaknesses: take(brief.weaknesses, BRIEF_MAX_DRAMA),
    suggestions: take(brief.suggestions, BRIEF_MAX_DRAMA),
    betaPoints: take(brief.betaPoints, BRIEF_MAX_BETA),
  };
}

/** Стоп-слова и короткие служебные частицы, которые не различают смысл замечаний. */
const STOP_WORDS = new Set([
  'и', 'в', 'во', 'не', 'что', 'он', 'на', 'я', 'с', 'со', 'как', 'а', 'то', 'все', 'она',
  'так', 'его', 'но', 'да', 'ты', 'к', 'у', 'же', 'вы', 'за', 'бы', 'по', 'только', 'ее',
  'мне', 'было', 'вот', 'от', 'меня', 'еще', 'нет', 'о', 'из', 'ему', 'теперь', 'когда',
  'даже', 'ну', 'вдруг', 'ли', 'если', 'уже', 'или', 'ни', 'быть', 'был', 'него', 'до',
  'вас', 'вам', 'ведь', 'там', 'потом', 'себя', 'ничего', 'ей', 'может', 'они', 'тут',
  'где', 'есть', 'надо', 'ней', 'для', 'мы', 'тебя', 'их', 'чем', 'была', 'сам', 'чтоб',
  'без', 'будто', 'чего', 'раз', 'тоже', 'себе', 'под', 'будет', 'тогда', 'кто', 'этот',
  'того', 'потому', 'этого', 'какой', 'совсем', 'ним', 'здесь', 'этом', 'один', 'почти',
  'мой', 'тем', 'чтобы', 'нее', 'сейчас', 'были', 'куда', 'зачем', 'всех', 'никогда',
  'можно', 'при', 'наконец', 'два', 'об', 'другой', 'хоть', 'после', 'над', 'больше',
  'тот', 'через', 'эти', 'нас', 'про', 'всего', 'них', 'какая', 'много', 'разве', 'три',
  'эту', 'моя', 'впрочем', 'хорошо', 'свою', 'этой', 'перед', 'иногда', 'лучше', 'чуть',
  'том', 'нельзя', 'такой', 'им', 'более', 'всегда', 'конечно', 'всю', 'между', 'это',
]);

/**
 * Нормализует замечание для сравнения: регистр, пробелы, пунктуация и стоп-слова
 * отбрасываются, чтобы близкие по смыслу пункты схлопывались в один.
 */
export function normalizeForDedup(text: string): string {
  const cleaned = (text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  const words = cleaned.split(' ').filter(w => w.length > 2 && !STOP_WORDS.has(w));
  return words.length > 0 ? words.join(' ') : cleaned;
}

/**
 * Преамбула паспорта правок: жёсткая иерархия замечаний. Порядок объявлен
 * один раз здесь, а не разбросан по промптам агентов — иначе модель получает
 * противоречивые «правила приоритета» из трёх мест.
 */
const REVISION_PRIORITY_PREAMBLE = `Порядок приоритета (верхний блок важнее нижнего; при расхождении пунктов выполняется верхний):
1. Указания автора главы — блок [ЗАМЕЧАНИЯ АВТОРА К ЭТОЙ ГЛАВЕ] выше паспорта: дословные цитаты автора обязательны.
2. Противоречия канону — устранить фактом, не стилем.
3. Невыполненный план главы — дописать недостающее событие, а не переписать сделанное.
4. Драматургия (критик) — внедрить, если не спорит с п.1–3.
5. Читательское восприятие (бета) — учесть мягко.

Правьте только перечисленное. Сцены, абзацы и факты вне паспорта не переписываются; объём правки — минимальный.`;

/**
 * Паспорт, когда единственные пункты правки — замечания автора.
 *
 * Раньше на этот случай в промпт уезжала сводка авторских цитат пунктами
 * паспорта — и они приходили ревизору трижды. Теперь паспорт ссылается на блок,
 * а не повторяет его: один факт — одно место.
 */
export const AUTHOR_FEEDBACK_PASSPORT =
  'Правки заданы блоком [ЗАМЕЧАНИЯ АВТОРА К ЭТОЙ ГЛАВЕ]. Других пунктов нет: правь только отмеченные там фрагменты, остальной текст не переписывай.';

/** Подпись «этот блок важнее следующего» — держит иерархию читаемой для модели. */
const NEXT_BLOCK_HINT = 'важнее следующего блока';

/**
 * Формирует человекочитаемый «паспорт правок», который Reviser получает
 * в качестве инструкции.
 *
 * Порядок секций — это и есть матрица приоритетов: автор → канон → план →
 * драматургия → бета. Секции, в которых ничего не выбрано, не попадают в итоговый
 * текст, а пересекающиеся пункты дедуплицируются по тому же порядку (первое
 * вхождение важнее): канон не может «съесть» замечание непрерывности.
 *
 * Номера секций назначаются по факту: первый присутствующий блок получает `[2]`,
 * следующий — `[3]`. Так паспорт без план-дыр выглядит ровно как раньше
 * (`[2] канон → [3] драматургия → [4] бета`), а с дырами просто вставляет блок, не
 * переписывая номера остальных.
 *
 * Уровень «автор» живёт не здесь: его несёт блок `[ЗАМЕЧАНИЯ АВТОРА К ЭТОЙ
 * ГЛАВЕ]`, который сборщик этапа вставляет отдельно и ровно один раз. Поэтому в
 * паспорте нумерация начинается с `[2]` — номер 1 объявлен преамбулой.
 */
export function buildRevisionSummary(brief: RevisionBrief): string {
  const seen = new Set<string>();
  const dedup = (items: string[]): string[] => {
    const out: string[] = [];
    for (const item of items) {
      const key = normalizeForDedup(item);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
    return out;
  };
  /** Дедуп + лимит группы: паспорт — инструкция, а не список на 30 пунктов. */
  const group = (items: string[] | undefined, limit: number): string[] =>
    dedup(items || []).slice(0, limit);

  // Порядок дедупа = порядок приоритета: первое вхождение важнее.
  // `styleNotes` в паспорт не входит: авторские цитаты ревизор получает блоком
  // `[ЗАМЕЧАНИЯ АВТОРА К ЭТОЙ ГЛАВЕ]` (см. `types/styleFeedback`), приоритет 1
  // объявлен преамбулой.
  const continuityIssues = group(brief.continuityIssues, BRIEF_MAX_CANON);
  const planGaps = group(brief.planGaps, BRIEF_MAX_PLAN);
  const weaknesses = group(brief.weaknesses, BRIEF_MAX_DRAMA);
  const suggestions = group(brief.suggestions, BRIEF_MAX_DRAMA);
  const betaPoints = group(brief.betaPoints, BRIEF_MAX_BETA);

  const bullet = (items: string[]) => items.map(s => `- ${s}`).join('\n');
  const blocks: string[] = [];

  if (continuityIssues.length > 0) {
    blocks.push(
      `Противоречия канону (${NEXT_BLOCK_HINT}):\n${bullet(continuityIssues)}`
    );
  }
  // План выше драматургии: «глава не сделала своего» лечится дописыванием, а не
  // переписыванием того, что уже сделано, — иначе правка спорит с планом.
  if (planGaps.length > 0) {
    blocks.push(
      `План главы не выполнен (${NEXT_BLOCK_HINT}):\n${bullet(planGaps)}`
    );
  }
  // Драматургия — один блок приоритета: слабые места и советы критика живут
  // вместе, иначе нумерация приоритетов двоится.
  const drama: string[] = [];
  if (weaknesses.length > 0) {
    drama.push(`Слабые места (обязательно исправить):\n${bullet(weaknesses)}`);
  }
  if (suggestions.length > 0) {
    drama.push(`Практические советы (внедрить):\n${bullet(suggestions)}`);
  }
  if (drama.length > 0) {
    blocks.push(`Драматургия, критик (${NEXT_BLOCK_HINT}):\n${drama.join('\n')}`);
  }
  if (betaPoints.length > 0) {
    blocks.push(
      `Читательское восприятие, бета (учесть мягко):\n${bullet(betaPoints)}`
    );
  }

  if (blocks.length === 0) return '';
  const sections = blocks.map((body, index) => `[${index + 2}] ${body}`);
  return [REVISION_PRIORITY_PREAMBLE, ...sections].join('\n\n');
}

/**
 * Извлекает нумерованный/маркированный список из свободного текста отзыва
 * бета-читателя. Если структура не найдена — возвращает пустой массив.
 */
export function parseNumberedPoints(text: string): string[] {
  if (!text) return [];
  const lines = text.split('\n');
  const points: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const match = trimmed.match(/^(?:\(?\d+[.)]|[-*•—])\s+(.*)$/);
    if (match && match[1] && match[1].trim().length > 3) {
      points.push(match[1].trim());
    }
  }
  return points;
}

/** Плоское представление выбора отдельных пунктов диффа изменений мира. */
type DiffSelection = Set<string>;

export function diffItemKey(category: string, index: number): string {
  return `${category}:${index}`;
}

/** Категории диффа в порядке отображения (массивы записей). */
const DIFF_CATEGORIES = [
  'charactersToCreate',
  'charactersToUpdate',
  'locationsToCreate',
  'locationsToUpdate',
  'itemsToCreate',
  'itemsToUpdate',
  'plotLinesToCreate',
  'plotLinesToUpdate',
] as const;

/** Минимум записи диффа, нужный для решения «это закрытие или нет». */
interface DiffRecordLike {
  status?: string;
}

/**
 * Запись диффа — закрытие арки (`plotLinesToUpdate` со статусом resolved или
 * abandoned). Такие записи применяются **всегда**: если финализатор назначил
 * закрытие, а Хранитель мира его подтвердил текстом, галочка пользователя не
 * должна оставить линию открытой навсегда.
 */
export function isLockedDiffRecord(category: string, record: DiffRecordLike | undefined): boolean {
  return category === 'plotLinesToUpdate' && isPlotLineClosedStatus(record?.status);
}

/** Категория диффа (ключ массива записей). */
type DiffCategory = (typeof DIFF_CATEGORIES)[number];

/**
 * Почему запись мира не попала в применяемый дифф.
 * `missing-quote` — модель не указала цитату; `quote-not-found` — цитата есть,
 * но её нет в тексте главы (пересказ, чужой фрагмент, выдумка).
 */
type SourceQuoteRejectReason = 'missing-quote' | 'quote-not-found';

/** Запись «Мира», отброшенная проверкой цитат, — автор может подтвердить её вручную. */
export interface RejectedDiffRecord {
  category: DiffCategory;
  /** Имя сущности: автор должен узнать запись в списке. */
  name: string;
  reason: SourceQuoteRejectReason;
  /** Сама запись: попадёт в дифф, только если автор поставит галочку. */
  record: Record<string, unknown>;
}

/** Подписи причин отказа для диалога «Обновление мира». */
export const SOURCE_QUOTE_REJECT_LABELS: Record<SourceQuoteRejectReason, string> = {
  'missing-quote': 'цитата не указана',
  'quote-not-found': 'цитата не найдена в тексте главы',
};

/** Ключ отброшенной записи — отдельное пространство, чтобы не столкнуться с диффом. */
export function rejectedDiffKey(item: RejectedDiffRecord, index: number): string {
  return `rejected:${item.category}:${index}`;
}

/**
 * Собирает дифф из вручную подтверждённых записей. Пользователь берёт факт на
 * себя: цитаты у этих записей нет, поэтому автоматически они не применяются.
 */
export function rejectedToDiff(
  rejected: RejectedDiffRecord[],
  selection: DiffSelection
): ExtractedEntityDiff {
  const buckets: Record<string, Array<Record<string, unknown>>> = {};
  for (const category of DIFF_CATEGORIES) buckets[category] = [];
  rejected.forEach((item, index) => {
    if (!selection.has(rejectedDiffKey(item, index))) return;
    buckets[item.category]?.push(item.record);
  });

  const result: ExtractedEntityDiff = {
    summaryOfEvents: '',
    emotionalScore: 0,
    charactersToCreate: [],
    charactersToUpdate: [],
    locationsToCreate: [],
    locationsToUpdate: [],
    itemsToCreate: [],
    itemsToUpdate: [],
    plotLinesToCreate: [],
    plotLinesToUpdate: [],
  };
  const target = result as unknown as Record<string, unknown>;
  for (const category of DIFF_CATEGORIES) target[category] = buckets[category];
  return result;
}

/** Склеивает два диффа по категориям (порядок записей сохраняется). */
export function mergeEntityDiffs(
  base: ExtractedEntityDiff,
  extra: ExtractedEntityDiff
): ExtractedEntityDiff {
  const result = { ...base } as unknown as Record<string, unknown>;
  for (const category of DIFF_CATEGORIES) {
    const left = (base[category] as unknown[] | undefined) ?? [];
    const right = (extra[category] as unknown[] | undefined) ?? [];
    result[category] = [...left, ...right];
  }
  return result as unknown as ExtractedEntityDiff;
}

function forEachDiffRecord(
  diff: ExtractedEntityDiff,
  visit: (category: DiffCategory, record: DiffRecordLike, index: number) => void
): void {
  for (const category of DIFF_CATEGORIES) {
    const list = diff[category] as DiffRecordLike[] | undefined;
    (list || []).forEach((record, index) => visit(category, record, index));
  }
}

/** Все ключи пунктов диффа (для «выбрать всё»); закрытия арки не выбираются. */
export function allDiffKeys(diff: ExtractedEntityDiff): string[] {
  const keys: string[] = [];
  forEachDiffRecord(diff, (category, record, index) => {
    if (isLockedDiffRecord(category, record)) return;
    keys.push(diffItemKey(category, index));
  });
  return keys;
}

/** Сколько всего записей в диффе (включая неотключаемые закрытия). */
export function countDiffItems(diff: ExtractedEntityDiff): number {
  let count = 0;
  forEachDiffRecord(diff, () => {
    count += 1;
  });
  return count;
}

/**
 * Возвращает копию диффа, оставляя только отмеченные пользователем пункты.
 * Закрытия арки остаются всегда: «запланировали закрытие — закрываем».
 */
export function filterEntityDiff(diff: ExtractedEntityDiff, selection: DiffSelection): ExtractedEntityDiff {
  const pick = <T,>(list: T[] | undefined, category: string): T[] =>
    (list || []).filter(
      (record, index) =>
        isLockedDiffRecord(category, record as DiffRecordLike) ||
        selection.has(diffItemKey(category, index))
    );

  return {
    ...diff,
    charactersToCreate: pick(diff.charactersToCreate, 'charactersToCreate'),
    charactersToUpdate: pick(diff.charactersToUpdate, 'charactersToUpdate'),
    locationsToCreate: pick(diff.locationsToCreate, 'locationsToCreate'),
    locationsToUpdate: pick(diff.locationsToUpdate, 'locationsToUpdate'),
    itemsToCreate: pick(diff.itemsToCreate, 'itemsToCreate'),
    itemsToUpdate: pick(diff.itemsToUpdate, 'itemsToUpdate'),
    plotLinesToCreate: pick(diff.plotLinesToCreate, 'plotLinesToCreate'),
    plotLinesToUpdate: pick(diff.plotLinesToUpdate, 'plotLinesToUpdate'),
  };
}
