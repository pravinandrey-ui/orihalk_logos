/**
 * Типы системы финализации книги: контроль «план ↔ факт», план завершения
 * (финализатор) и отчёт аудита финала.
 *
 * Модуль не зависит от агентов и стора — это чистый слой данных, который
 * используют и `utils/finaleControl.ts`, и UI-диалоги, и раннеры агентов.
 */

/** Тип финала: закрытый / открытый / гибридный. */
export type FinaleMode = 'closed' | 'open' | 'hybrid';

/** Подписи режимов — общие для UI, промптов и отчётов. */
export const FINALE_MODE_LABELS: Record<FinaleMode, string> = {
  closed: 'Закрытый',
  open: 'Открытый',
  hybrid: 'Гибридный',
};

/** Короткие пояснения режимов — для карточек выбора в диалоге. */
export const FINALE_MODE_HINTS: Record<FinaleMode, string> = {
  closed: 'Все арки завершены «висящих» вопросов не остаётся',
  open: 'Часть линий намеренно оставлена открытой — задел на продолжение',
  hybrid: 'Основные линии закрыты, допускается 1–N открытых крючков',
};

/** Допуск открытых линий по умолчанию для гибридного финала. */
export const DEFAULT_MAX_OPEN_THREADS = 1;

/**
 * Доля написанных глав, после которой финализатор предлагает вшить закрытия
 * («ранняя фаза»). Мягкий сигнал: прогон не останавливается, но писатель и
 * планировщик уже знают расписание закрытий.
 */
export const DEFAULT_EARLY_PLAN_RATIO = 0.7;

/** Фаза подхода к финалу: ранняя (мягкий сигнал) и пред-финальная (пауза). */
export type FinaleApproachPhase = 'early' | 'finale';

/** Вердикт по конкретной сюжетной линии: уже закрыта / к закрытию / намеренно открыта. */
export type FinaleThreadVerdict = 'resolved' | 'to_close' | 'intentionally_open';

export interface FinaleThreadAssessment {
  name: string;
  /** Текущий статус линии из факта книги (`planned` / `in_progress` / …). */
  status: string;
  verdict: FinaleThreadVerdict;
  /** Предлагаемая (или фактическая) глава закрытия. */
  resolutionChapter?: number;
  /** «Как закрыта» — факт из Библии (только у закрытых линий). */
  resolutionSummary?: string;
  note: string;
}

/** Характер предложенной главы: новая, меняется или остаётся как есть. */
type FinaleChapterKind = 'new' | 'changed' | 'existing';

interface FinaleChapterProposal {
  /** Номер главы (1-based). 0 — номер не задан, считается по порядку. */
  number: number;
  title: string;
  plan: string;
  /** Имена сюжетных линий, которые эта глава закрывает. */
  closes: string[];
  kind: FinaleChapterKind;
}

/** Результат финализатора: оценка полноты «план ↔ факт» и план завершения. */
export interface FinalePlanResult {
  mode: FinaleMode;
  /** Детерминированная полнота 0–100% (доля закрытых линий с учётом допуска). */
  completeness: number;
  verdict: string;
  suggestions: string[];
  threads: FinaleThreadAssessment[];
  chapters: FinaleChapterProposal[];
  /** Предложение по числу глав: > 0 — добавить, < 0 — сократить, 0 — не менять. */
  chapterCountDelta: number;
  /**
   * План **не предложен**: при незаписанном финале ответ модели не назвал ни
   * одной главы завершения и не сдвинул их число. Это отдельное состояние, а не
   * «применять нечего»: приложение предлагает составить план заново или в чате.
   */
  empty?: boolean;
}

type FinaleRiskSeverity = 'critical' | 'warning' | 'info';

export interface FinaleRisk {
  severity: FinaleRiskSeverity;
  issue: string;
  entityName?: string;
  explanation: string;
  suggestion: string;
  /** Источник риска: детерминированная проверка или ИИ. */
  source?: 'local' | 'llm';
}

/** Отчёт аудита финала: детерминированная часть + ИИ-оценка логичности. */
export interface FinaleAuditResult {
  closedCount: number;
  openThreads: FinaleThreadAssessment[];
  risks: FinaleRisk[];
  logicalScore: number;
  verdict: string;
  passed: boolean;
}

/**
 * Per-book настройка финала. Все поля опциональны: у книг, сохранённых до
 * появления финализации, конфига нет — при чтении нормализуется в
 * `mode: undefined`, `autoFinalize: true`.
 */
export interface FinaleConfig {
  mode?: FinaleMode;
  maxOpenThreads?: number;
  /** Авто-контроль в непрерывной генерации: пауза у целевой главы. */
  autoFinalize?: boolean;
  /** Последний применённый план завершения — для быстрого переоткрытия. */
  lastPlan?: FinalePlanResult;
  /** Доля написанных глав, с которой предлагается раннее планирование (0–1). */
  earlyPlanRatio?: number;
  /**
   * План уже вшит: ранний мягкий сигнал больше не показывается. Ставится
   * применением плана, снимается «Дофинализировать».
   */
  earlyPlanDone?: boolean;
}

/** Нормализованный допуск открытых крючков: целое ≥ 0, дефолт 1. */
export function normalizeMaxOpenThreads(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : DEFAULT_MAX_OPEN_THREADS;
  return Math.max(0, Math.min(20, n));
}
