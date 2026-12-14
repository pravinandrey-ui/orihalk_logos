import {
  SCENE_PLAN_FIELDS,
  type ScenePlan,
  type ScenePlanKey,
} from '../types/scenePlan';

/**
 * Карточка сцены: нормализация, проверки и блок промпта.
 *
 * Проверки детерминированные и мягкие: они не запрещают писать, а показывают,
 * какие поля сцены пусты. «Есть ли настоящий выбор с ценой» решает автор/модель.
 */

export interface ScenePlanIssue {
  key: ScenePlanKey | 'scene';
  severity: 'P0' | 'P1' | 'P2';
  message: string;
}

const MAX_FIELD = 600;
/** Предел одного поля карточки — тот же, что применяет `normalizeScenePlan`. */
export const SCENE_PLAN_FIELD_MAX = MAX_FIELD;

/** Пустые поля убираются: «карточка с пустыми ключами» — не карточка. */
export function normalizeScenePlan(
  raw: Partial<Record<ScenePlanKey, string>> | null | undefined
): ScenePlan | null {
  if (!raw) return null;
  const result: ScenePlan = {};
  for (const field of SCENE_PLAN_FIELDS) {
    const value = (raw[field.key] || '').replace(/\s+/g, ' ').trim().slice(0, MAX_FIELD);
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
  if (!(plan.place || '').trim()) {
    issues.push({ key: 'place', severity: 'P1', message: 'Не задано место/время сцены.' });
  }
  if (!(plan.exit || '').trim()) {
    issues.push({ key: 'exit', severity: 'P2', message: 'Не задан выход: чем сцена зацепит следующую.' });
  }
  return issues;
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
  return `[КАРТОЧКА СЦЕНЫ]\n${lines.join('\n')}\nДержи сцену на этих решениях: не пересказывай их, а показывай действием.`;
}
