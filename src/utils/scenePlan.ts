import {
  SCENE_PLAN_FIELDS,
  type ScenePlan,
  type ScenePlanKey,
} from '../types/scenePlan';
import { isBeat } from '../types/story';

/**
 * Карточка сцены: нормализация, проверки и блок промпта.
 *
 * Проверки детерминированные и мягкие: они не запрещают писать, а показывают,
 * какие поля сцены пусты. «Есть ли настоящий выбор с ценой» решает автор/модель.
 */

export interface ScenePlanIssue {
  key: ScenePlanKey | 'beat' | 'uniqueAction' | 'powerShift' | 'scene';
  severity: 'P0' | 'P1' | 'P2';
  message: string;
}

const MAX_FIELD = 600;
/** Предел одного поля карточки — тот же, что применяет `normalizeScenePlan`. */
export const SCENE_PLAN_FIELD_MAX = MAX_FIELD;

/** Допустимые значения `powerShift`: только эти три и уходят в промпт. */
export const POWER_SHIFTS = ['power', 'trust', 'knowledge'] as const;
export type PowerShift = (typeof POWER_SHIFTS)[number];

export function isPowerShift(value: string): value is PowerShift {
  return (POWER_SHIFTS as readonly string[]).includes(value);
}

/** Поля разнообразия карточки: не текстовые поля из `SCENE_PLAN_FIELDS`. */
export const SCENE_PLAN_EXTRA_KEYS = ['beat', 'uniqueAction', 'powerShift'] as const;

/** Черновик карточки из UI/плана серии: поля пока строковые и могут быть пустыми. */
export type RawScenePlan = Partial<Record<ScenePlanKey, string>> & {
  beat?: string;
  uniqueAction?: string;
  powerShift?: string;
};

/**
 * Вход нормализатора из JSON/API: поля могут прийти строкой, массивом строк
 * или null. Внутри карточки всё сводится к строкам — старые потребители не
 * видят нового типа.
 */
export type ScenePlanInput = Partial<
  Record<ScenePlanKey, string | string[] | null | undefined>
> & {
  beat?: string | null;
  uniqueAction?: string | null;
  powerShift?: string | null;
};

function normalizeText(value: unknown): string {
  if (Array.isArray(value)) {
    return value
      .map(item => normalizeText(item))
      .filter(Boolean)
      .join(', ')
      .slice(0, MAX_FIELD);
  }
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, MAX_FIELD);
}

/**
 * Нормализация и валидация типа трёх «разнообразных» полей карточки.
 *
 * Модель может прислать «Confrontation», « POWER » или неизвестный бит —
 * в типизированную карточку попадает только корректное значение. Пустой или
 * неизвестный beat/powerShift просто не пишется, а не ломает `ScenePlan`.
 */
export function normalizeSceneExtras(
  raw: { beat?: unknown; uniqueAction?: unknown; powerShift?: unknown } | null | undefined
): Pick<ScenePlan, 'beat' | 'uniqueAction' | 'powerShift'> {
  const beat = normalizeText(raw?.beat).toLowerCase();
  const uniqueAction = normalizeText(raw?.uniqueAction);
  const powerShift = normalizeText(raw?.powerShift).toLowerCase();
  return {
    ...(beat && isBeat(beat) ? { beat } : {}),
    ...(uniqueAction ? { uniqueAction } : {}),
    ...(powerShift && isPowerShift(powerShift) ? { powerShift } : {}),
  };
}

/** Сколько полей разнообразия заполнено — для счётчика и сводки карточки. */
export function scenePlanExtraFilled(plan: ScenePlan | null | undefined): number {
  if (!plan) return 0;
  return SCENE_PLAN_EXTRA_KEYS.filter(key => (plan[key] || '').trim().length > 0).length;
}

/** Пустые поля убираются: «карточка с пустыми ключами» — не карточка. */
export function normalizeScenePlan(
  raw: RawScenePlan | ScenePlanInput | null | undefined
): ScenePlan | null {
  if (!raw) return null;
  const source = raw as Record<string, unknown>;
  const result: ScenePlan = { ...normalizeSceneExtras(source) };
  for (const field of SCENE_PLAN_FIELDS) {
    // JSON архитектора/плана серии может принести список строкой-массивом
    // (`documents: ["пропуск", "справка"]`): нормализуем в одну строку, чтобы
    // старые потребители карточки (UI и промпты) не видели новый тип поля.
    const value = normalizeText(source[field.key]);
    if (value) result[field.key] = value;
  }
  return Object.keys(result).length > 0 ? result : null;
}

/** Сколько полей заполнено — для счётчика карточки. */
export function scenePlanFilled(plan: ScenePlan | null | undefined): number {
  if (!plan) return 0;
  return SCENE_PLAN_FIELDS.filter(field => (plan[field.key] || '').trim().length > 0).length;
}

/**
 * Проверки карточки. P0 — без этого сцена не сцена; P1 — сцена есть, но
 * контекст потерян; P2 — выход/нужды можно добрать позже.
 */
export function validateScenePlan(
  plan: ScenePlan | null | undefined
): ScenePlanIssue[] {
  if (!plan) {
    return [
      {
        key: 'scene',
        severity: 'P1',
        message: 'Карточка сцены пуста: план главы не отделяет цель, поворот и цену.',
      },
    ];
  }
  const issues: ScenePlanIssue[] = [];
  const require = (key: ScenePlanKey, message: string) => {
    if (!(plan[key] || '').trim()) issues.push({ key, severity: 'P0', message });
  };
  require('goal', 'Не задана цель героя в сцене.');
  require('obstacle', 'Не задано препятствие: без него нет конфликта.');
  require('turn', 'Не задан поворот: сцена не меняет положение героя.');
  require('decision', 'Не задано решение героя после поворота.');
  require('cost', 'Не задана цена решения.');

  if (!(plan.pov || '').trim()) {
    issues.push({ key: 'pov', severity: 'P1', message: 'Не задан POV: непонятно, чьими глазами смотрим.' });
  }
  if (!(plan.place || '').trim() && !(plan.time || '').trim()) {
    issues.push({ key: 'place', severity: 'P1', message: 'Не задано место/время сцены.' });
  } else if (!(plan.time || '').trim()) {
    issues.push({
      key: 'time',
      severity: 'P2',
      message: 'Не задано время сцены: хронологию между главами будет трудно проверить.',
    });
  }
  if (!(plan.uniqueAction || '').trim()) {
    issues.push({
      key: 'uniqueAction',
      severity: 'P1',
      message: 'Не задано уникальное действие: сцену нечем отличить от похожей главы.',
    });
  }
  if (!(plan.powerShift || '').trim()) {
    issues.push({
      key: 'powerShift',
      severity: 'P2',
      message: 'Не задано, что меняется к концу сцены: власть, доверие или знание.',
    });
  }
  if (!(plan.exit || '').trim()) {
    issues.push({ key: 'exit', severity: 'P2', message: 'Не задан выход: чем сцена зацепит следующую.' });
  }
  return issues;
}

const LINES_PATTERNS: Array<{ key: ScenePlanKey; label: RegExp }> = [
  { key: 'time', label: /^\s*(?:\d+[.)]\s*)?ВРЕМЯ\s*[:—-]\s*(.+)$/im },
  { key: 'documents', label: /^\s*(?:\d+[.)]\s*)?ДОКУМЕНТЫ\s*[:—-]\s*(.+)$/im },
  { key: 'introduces', label: /^\s*(?:\d+[.)]\s*)?(?:ВВОДИТ|ВВОДИТ\s+ВПЕРВЫЕ)\s*[:—-]\s*(.+)$/im },
  {
    key: 'advances',
    label: /^\s*(?:\d+[.)]\s*)?(?:ДВИГАЕТ\s+ЛИНИИ|ПРОДВИГАЕТ\s+ЛИНИИ|ЛИНИИ)\s*[:—-]\s*(.+)$/im,
  },
  {
    key: 'resolves',
    label: /^\s*(?:\d+[.)]\s*)?(?:ЗАКРЫВАЕТ\s+ЛИНИИ|ЗАКРЫТИЕ\s+ЛИНИЙ)\s*[:—-]\s*(.+)$/im,
  },
  {
    key: 'mustAdvance',
    label: /^\s*(?:\d+[.)]\s*)?(?:ОБЯЗАТЕЛЬНО\s+ПРОДВИНУТЬ|MUST\s+ADVANCE)\s*[:—-]\s*(.+)$/im,
  },
  {
    key: 'mustReveal',
    label: /^\s*(?:\d+[.)]\s*)?(?:ОБЯЗАТЕЛЬНО\s+РАСКРЫТЬ|MUST\s+REVEAL)\s*[:—-]\s*(.+)$/im,
  },
  {
    key: 'forbidden',
    label: /^\s*(?:\d+[.)]\s*)?(?:ЗАПРЕЩЕНО|ЗАПРЕТЫ)\s*[:—-]\s*(.+)$/im,
  },
];

/**
 * Контракт сцены из текстового плана: строки «ТИП СЦЕНЫ: …»,
 * «УНИКАЛЬНОЕ ДЕЙСТВИЕ: …», «СДВИГ: …» и новые строки контракта
 * (время, документы, вводит, линии, обязательства, запреты). Неизвестный бит
 * отбрасывается — нормализатор тот же, что у карточки.
 */
export function parseScenePlanLines(text: string): ScenePlan | null {
  const pick = (label: RegExp): string => {
    const match = text.match(label);
    return match?.[1]?.trim() ?? '';
  };
  const raw: Record<string, unknown> = {
    beat: pick(/^\s*(?:\d+[.)]\s*)?ТИП\s+СЦЕНЫ\s*[:—-]\s*(.+)$/im),
    uniqueAction: pick(/^\s*(?:\d+[.)]\s*)?УНИКАЛЬНОЕ\s+ДЕЙСТВИЕ\s*[:—-]\s*(.+)$/im),
    powerShift: pick(/^\s*(?:\d+[.)]\s*)?СДВИГ(?:\s+ВЛАСТИ)?\s*[:—-]\s*(.+)$/im),
  };
  for (const { key, label } of LINES_PATTERNS) {
    raw[key] = pick(label);
  }
  return normalizeScenePlan(raw as RawScenePlan);
}

/** `true`, если все P0-поля заполнены. */
export function isScenePlanReady(plan: ScenePlan | null | undefined): boolean {
  return !!plan && validateScenePlan(plan).every(issue => issue.severity !== 'P0');
}

/** Блок промпта: только заполненные поля, без пустых строк. */
export function buildScenePlanBlock(plan: ScenePlan | null | undefined): string {
  if (!plan) return '';
  const lines = SCENE_PLAN_FIELDS.filter(field => (plan[field.key] || '').trim()).map(
    field => `- ${field.label}: ${plan[field.key]!.trim()}`
  );
  if (plan.beat) lines.push(`- Тип сцены: ${plan.beat}`);
  if (plan.uniqueAction?.trim()) lines.push(`- Уникальное действие: ${plan.uniqueAction.trim()}`);
  if (plan.powerShift) lines.push(`- Что меняется: ${plan.powerShift}`);
  if (lines.length === 0) return '';
  return `[КАРТОЧКА СЦЕНЫ]\n${lines.join('\n')}\nДержи сцену на этих решениях: не пересказывай их, а показывай действием. Соблюдай запреты сцены и причинно-следственную связь: поворот должен вытекать из препятствия, а решение — из поворота и иметь цену.`;
}
