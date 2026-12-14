/**
 * Реестр причин: типы, порядок слоёв и правила сортировки.
 *
 * Отдельный модуль от сбора (`bookDiagnostics.ts`) — это шов по ответственности:
 * типы и порядок читают и карточки интерфейса, и сборщик; сам сбор знает про
 * книгу и соседние сводки. Так «список причин» не тянет за собой вычисления.
 */

import type { DetailsTab } from './commandBus';
import type { IssueCertainty } from '../types/analysis';

type IssueCode =
  | 'no-brief'
  | 'chapter-without-plan'
  | 'chapter-plan-no-text'
  | 'scene-card-gaps'
  | 'ledger-conflict'
  | 'genre-promise-missed'
  | 'scene-needs-unavailable'
  | 'voice-drift'
  | 'genre-brief-gap'
  | 'review-comment-orphaned'
  | 'pipeline-health'
  | 'prompt-drift'
  | 'run-truncated'
  | 'bible-stale'
  | 'continuity-issues'
  /** Структура графа повествования: цикл, висячая ссылка, ветка без развилки. */
  | 'narrative-graph'
  | 'finale-open-lines'
  /** План завершения назначил закрытие линии главе, а глава вышла без развязки. */
  | 'finale-plan-drift'
  | 'no-style'
  | 'chapter-out-of-range'
  | 'config-drift'
  | 'truncated-pipeline'
  | 'api-errors'
  | 'analysis-missing'
  | 'manual-edit';

type IssueLayer = 'idea' | 'structure' | 'pipeline' | 'prompt' | 'canon' | 'style' | 'volume' | 'technical';
export type IssueSeverity = 'critical' | 'warning' | 'info';

type IssueActionKind =
  | 'open-agent-tab'
  | 'open-volume-settings'
  | 'open-finale'
  | 'open-style-selector'
  | 'switch-chapter';

export interface IssueAction {
  kind: IssueActionKind;
  label: string;
  tab?: DetailsTab;
  chapterId?: string;
  step?: 'audit' | 'mode';
}

export interface BookIssue {
  code: IssueCode;
  layer: IssueLayer;
  severity: IssueSeverity;
  certainty: IssueCertainty;
  title: string;
  detail?: string;
  chapterNumber?: number;
  chapterId?: string;
  /** Одна кнопка-переход «что делать». */
  action?: IssueAction;
  /** Сколько раз встретилось (по главам). */
  occurrences: number;
  /** Доля глав с этой причиной ≥ 0.6 при 3+ написанных главах. */
  systemic: boolean;
}

const LAYER_ORDER: IssueLayer[] = [
  'idea',
  'structure',
  'prompt',
  'canon',
  'style',
  'volume',
  'technical',
];

export const LAYER_LABELS: Record<IssueLayer, string> = {
  idea: 'Замысел',
  structure: 'Структура',
  pipeline: 'Пайплайн',
  prompt: 'Промпт и модель',
  canon: 'Канон',
  style: 'Стиль',
  volume: 'Объём',
  technical: 'Техника',
};

export const SEVERITY_LABELS: Record<IssueSeverity, string> = {
  critical: 'Критично',
  warning: 'Внимание',
  info: 'Подсказка',
};

export const CERTAINTY_LABELS: Record<IssueCertainty, string> = {
  fact: 'Точно',
  likely: 'Вероятно',
  'low-data': 'Мало данных',
};

const SEVERITY_ORDER: Record<IssueSeverity, number> = { critical: 0, warning: 1, info: 2 };
const CERTAINTY_ORDER: Record<IssueCertainty, number> = { fact: 0, likely: 1, 'low-data': 2 };

/** Сортировка: системные → severity → достоверность → номер главы. */
export function sortIssues(issues: BookIssue[]): BookIssue[] {
  return [...issues].sort((a, b) => {
    if (a.systemic !== b.systemic) return a.systemic ? -1 : 1;
    if (a.severity !== b.severity) return SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (a.certainty !== b.certainty) return CERTAINTY_ORDER[a.certainty] - CERTAINTY_ORDER[b.certainty];
    return (a.chapterNumber ?? 0) - (b.chapterNumber ?? 0);
  });
}

export interface IssueGroup {
  layer: IssueLayer;
  label: string;
  issues: BookIssue[];
}

/** Группировка по слоям в порядке «замысел → … → техника». Пустые слои не выводятся. */
export function groupIssues(issues: BookIssue[]): IssueGroup[] {
  const sorted = sortIssues(issues);
  return LAYER_ORDER.map(layer => ({
    layer,
    label: LAYER_LABELS[layer],
    issues: sorted.filter(issue => issue.layer === layer),
  })).filter(group => group.issues.length > 0);
}

/** Сколько причин системные (для бейджа в рабочей зоне и вердикта). */
export function systemicCount(issues: BookIssue[]): number {
  return issues.filter(issue => issue.systemic).length;
}

/** Причины, достойные бейджа: всё, кроме подсказок. */
export function actionableIssues(issues: BookIssue[]): BookIssue[] {
  return sortIssues(issues).filter(issue => issue.severity !== 'info');
}

/**
 * Причины, относящиеся к открытой главе: причины самой главы плюс книжные
 * причины, у которых главы нет (замысел, Библия, финал, стиль). Без `chapterId`
 * остаются только книжные — «общий» взгляд, когда глава не выбрана.
 */
function issuesForChapter(
  issues: BookIssue[],
  chapterId: string | null | undefined
): BookIssue[] {
  if (!chapterId) return issues.filter(issue => !issue.chapterId);
  return issues.filter(issue => !issue.chapterId || issue.chapterId === chapterId);
}

/**
 * Причины для уведомления в рабочей зоне: та же выборка по главе, но без
 * `info`-подсказок — бейдж называет то, что стоит исправить.
 */
export function notificationIssues(
  issues: BookIssue[],
  chapterId: string | null | undefined
): BookIssue[] {
  return actionableIssues(issuesForChapter(issues, chapterId));
}

/**
 * Ключ причины для игнора: код + глава + заголовок.
 *
 * Порядок в списке и `occurrences` меняются от любой правки, поэтому в ключ они
 * не входят — иначе игнор «слетал» бы после следующего разбора. Глава входит:
 * одно и то же замечание в главе 2 и в главе 7 — две разные причины, и скрыть
 * одну не значит скрыть другую.
 */
function stableIssueTitle(title: string): string {
  // Счётчики («2 замечания» → «5 замечаний») и номера меняются от любой правки,
  // но не делают причину другой. Глава уже входит в ключ отдельно.
  return title
    .toLowerCase()
    // Числительные и подписи-счётчики меняются вместе с количеством: «2
    // замечания» и «5 замечаний» — одна причина, а не две.
    .replace(/(?<!\p{L})(?:замечани\p{L}*|запис\p{L}*|глав\p{L}*|лини\p{L}*|сцен\p{L}*|слов\p{L}*)(?!\p{L})/gu, ' ')
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Старый ключ до нормализации заголовка: нужен, чтобы не сбросить игнор. */
function legacyIssueKey(issue: BookIssue): string {
  return `${issue.code}|${issue.chapterId ?? ''}|${issue.title}`;
}

export function issueKey(issue: BookIssue): string {
  return `${issue.code}|${issue.chapterId ?? ''}|${stableIssueTitle(issue.title)}`;
}

/** Игнорируется ли причина (список ключей живёт в книге). */
export function isIssueIgnored(
  issue: BookIssue,
  ignoredKeys: readonly string[] | undefined
): boolean {
  return (
    !!ignoredKeys &&
    (ignoredKeys.includes(issueKey(issue)) || ignoredKeys.includes(legacyIssueKey(issue)))
  );
}

/**
 * Причины без игнорированных. Единственная точка фильтрации: её используют
 * бейдж рабочей зоны, «Аналитика» и диалог — иначе игнор в одном месте не
 * совпадал бы с игнором в другом.
 */
export function filterIgnoredIssues(
  issues: BookIssue[],
  ignoredKeys: readonly string[] | undefined
): BookIssue[] {
  if (!ignoredKeys || ignoredKeys.length === 0) return issues;
  return issues.filter(issue => !isIssueIgnored(issue, ignoredKeys));
}

/** Сколько причин из выборки игнорируется (для переключателя «показать»). */
export function ignoredIssueCount(
  issues: BookIssue[],
  ignoredKeys: readonly string[] | undefined
): number {
  if (!ignoredKeys || ignoredKeys.length === 0) return 0;
  return issues.filter(issue => isIssueIgnored(issue, ignoredKeys)).length;
}

/** Доля глав с причиной ≥ 0.6 при 3+ написанных главах — причина системная. */
export function withSystemic(issues: BookIssue[], written: number): BookIssue[] {
  const byCode = new Map<string, number>();
  for (const issue of issues) byCode.set(issue.code, (byCode.get(issue.code) ?? 0) + 1);
  return issues.map(issue => {
    const episodes = Math.max(issue.occurrences, byCode.get(issue.code) ?? 0);
    return {
      ...issue,
      systemic: written >= 3 && episodes / written >= 0.6,
    };
  });
}
