/**
 * «Паспорт правок» из результатов analysis-этапов.
 *
 * Один код для двух путей: авто-прогон (`useContinuousGeneration`) и ручная
 * палитра агентов (`useAgentRuns`). Раньше авто-режим брал только последний
 * analysis-этап, поэтому замечания критика терялись, если после него шёл
 * бета-читатель.
 */

import { ContinuityCheckResult, CritiqueResult } from '../types/agent';
import {
  RevisionBrief,
  buildRevisionSummary,
  emptyRevisionBrief,
  parseNumberedPoints,
} from '../types/revision';
import { parseBetaRemarks } from './betaFeedback';

/** Один analysis-результат в том виде, в каком его отдал этап. */
export interface AnalysisResult {
  agentId: string;
  text: string;
  /**
   * Версия текста, по которой получен результат. Нужна ревизии: если автор
   * правил главу, пока висела пауза «замечания → ревизия», замечания относятся
   * к прежнему тексту, и об этом надо сказать, а не делать вид, что всё свежо.
   */
  textUpdatedAt?: number;
}

/** Состояние агентов, из которого собирается brief в ручном режиме. */
export interface RevisionBriefState {
  critique?: CritiqueResult | null;
  continuity?: ContinuityCheckResult | null;
  beta?: string | null;
}

/** Подписи источников замечаний для чипов в шапке диалога. */
export const ANALYSIS_SOURCE_LABELS: Record<string, string> = {
  critic: 'Критик',
  betaReader: 'Бета-читатель',
  continuityChecker: 'Непрерывность',
};

/** Максимальная длина «одного тезиса», извлечённого из свободного текста. */
const THESIS_MAX = 240;

function tryParseJson(text: string): unknown {
  const trimmed = (text || '').trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map(item => (typeof item === 'string' ? item.trim() : ''))
    .filter(item => item.length > 0);
}

/** Первый содержательный тезис свободного текста (сжатый до одной строки). */
export function firstThesis(text: string): string {
  const line = (text || '')
    .split('\n')
    .map(l => l.replace(/^[\s>*\-–—•\d.)]+/, '').trim())
    .find(l => l.length > 0);
  if (!line) return '';
  return line.length > THESIS_MAX ? `${line.slice(0, THESIS_MAX).trimEnd()}…` : line;
}

/** Нумерованные пункты, а если структуры нет — единственный тезис. */
function pointsOrThesis(text: string): string[] {
  const points = parseNumberedPoints(text);
  if (points.length > 0) return points;
  const thesis = firstThesis(text);
  return thesis ? [thesis] : [];
}

/** Замечания непрерывности из JSON-ответа агента. */
export function continuityPointsFromJson(value: unknown): string[] {
  const record = asRecord(value);
  const issues = record?.issues;
  if (!Array.isArray(issues)) return [];
  const points: string[] = [];
  for (const raw of issues) {
    // Свой агент может отдать просто список строк — это тоже замечания.
    if (typeof raw === 'string') {
      const point = raw.trim();
      if (point) points.push(point);
      continue;
    }
    const issue = asRecord(raw);
    if (!issue) continue;
    const head = typeof issue.issue === 'string' ? issue.issue.trim() : '';
    const suggestion = typeof issue.suggestion === 'string' ? issue.suggestion.trim() : '';
    if (!head) continue;
    // Severity — не украшение: триаж читает `[critical]` и поднимает замечание
    // до P0. Без префикса критическая нестыковка выглядела бы как «стиль».
    const severity = typeof issue.severity === 'string' ? issue.severity.trim() : '';
    const prefix =
      severity === 'critical' || severity === 'warning' || severity === 'info'
        ? `[${severity}] `
        : '';
    points.push(`${prefix}${suggestion ? `${head} — ${suggestion}` : head}`);
  }
  return points;
}

/**
 * Замечания непрерывности из текста ответа: JSON-поле `issues` или, если ответ
 * пришёл свободным текстом, нумерованные пункты. Один разбор на паспорт правок
 * и панель «Замечания», иначе continuity печаталась бы сырым JSON.
 */
export function parseContinuityPoints(text: string): string[] {
  const trimmed = (text || '').trim();
  if (!trimmed) return [];
  const parsed = tryParseJson(trimmed);
  // JSON — структурированный ответ: фолбэк «первый тезис» печатал бы сырые
  // фигурные скобки. Нет поля `issues` — значит замечаний нет.
  if (parsed) return continuityPointsFromJson(parsed);
  return pointsOrThesis(trimmed);
}

/**
 * Критика из JSON-ответа агента: слабые места, советы и **невыполненные
 * обязательства плана**.
 *
 * `planCompliance` — отдельная группа паспорта, а не часть `weaknesses`: дыра
 * плана лечится дописыванием недостающего события, а слабое место — правкой
 * фразы. Второй список приезжает и от старых ответов, у которых поля нет вовсе
 * (пустой массив — «не проверял»).
 */
function critiqueFromJson(value: unknown): {
  weaknesses: string[];
  suggestions: string[];
  planGaps: string[];
} {
  const record = asRecord(value);
  if (!record) return { weaknesses: [], suggestions: [], planGaps: [] };
  // `analysisSummary` — это логика оценок, а не замечание: в ревизию не отдаём.
  return {
    weaknesses: asStringArray(record.weaknesses),
    suggestions: asStringArray(record.concreteSuggestions),
    planGaps: asStringArray(record.planCompliance),
  };
}

function applyResult(brief: RevisionBrief, result: AnalysisResult): void {
  const text = (result.text || '').trim();
  if (!text) return;
  const parsed = tryParseJson(text);

  switch (result.agentId) {
    case 'critic': {
      const { weaknesses, suggestions, planGaps } = parsed
        ? critiqueFromJson(parsed)
        : { weaknesses: pointsOrThesis(text), suggestions: [] as string[], planGaps: [] as string[] };
      brief.weaknesses.push(...weaknesses);
      brief.suggestions.push(...suggestions);
      brief.planGaps.push(...planGaps);
      return;
    }
    case 'betaReader':
      // Только замечания: «что работает» и кривая — читательский отзыв для
      // автора, а не пункт правки (`parseBetaRemarks`).
      brief.betaPoints.push(...parseBetaRemarks(text));
      return;
    case 'continuityChecker': {
      brief.continuityIssues.push(...parseContinuityPoints(text));
      return;
    }
    default: {
      // Свой агент: JSON или свободный текст — оба случая сводим к замечаниям.
      if (parsed) {
        const { weaknesses, suggestions, planGaps } = critiqueFromJson(parsed);
        const continuity = continuityPointsFromJson(parsed);
        const summaryRecord = asRecord(parsed);
        const summary =
          typeof summaryRecord?.analysisSummary === 'string'
            ? summaryRecord.analysisSummary.trim()
            : '';
        const added = [...weaknesses, ...suggestions, ...continuity, ...planGaps];
        if (added.length > 0) {
          brief.weaknesses.push(...weaknesses);
          brief.suggestions.push(...suggestions);
          brief.continuityIssues.push(...continuity);
          brief.planGaps.push(...planGaps);
          return;
        }
        if (summary) {
          brief.weaknesses.push(summary);
          return;
        }
        brief.weaknesses.push(firstThesis(JSON.stringify(parsed)));
        return;
      }
      brief.weaknesses.push(...pointsOrThesis(text));
    }
  }
}

/** Дедуп без потери порядка: точные повторы после нормализации схлопываются. */
function dedup(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const key = item.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item.trim());
  }
  return out;
}

/** Brief из накопленных analysis-результатов авто-прогона. */
export function buildRevisionBriefFromAnalyses(results: AnalysisResult[]): RevisionBrief {
  const brief = emptyRevisionBrief();
  for (const result of results) applyResult(brief, result);
  return {
    weaknesses: dedup(brief.weaknesses),
    suggestions: dedup(brief.suggestions),
    continuityIssues: dedup(brief.continuityIssues),
    planGaps: dedup(brief.planGaps),
    betaPoints: dedup(brief.betaPoints),
    // Замечания к стилю живут в главе (`Chapter.styleFeedback`) и приходят в
    // бриф отдельным путём — авто-прогон их не собирает.
    styleNotes: [],
  };
}

/** Brief из состояния ручной палитры агентов. */
export function buildRevisionBriefFromState(state: RevisionBriefState): RevisionBrief {
  const results: AnalysisResult[] = [];
  if (state.critique) {
    const critique = state.critique;
    results.push({
      agentId: 'critic',
      text: JSON.stringify({
        weaknesses: critique.weaknesses || [],
        concreteSuggestions: critique.concreteSuggestions || [],
        // План-дыры идут отдельной группой паспорта; у старых ответов поля нет.
        planCompliance: critique.planCompliance || [],
      }),
    });
  }
  if (state.beta) results.push({ agentId: 'betaReader', text: state.beta });
  if (state.continuity) {
    // В палитре замечание уже разделено на «что» и «как исправить»: в паспорт
    // правок идёт сам факт, а рецепт остаётся в карточке агента.
    results.push({
      agentId: 'continuityChecker',
      text: JSON.stringify({
        ...state.continuity,
        issues: (state.continuity.issues || []).map(issue => ({ issue: issue.issue })),
      }),
    });
  }
  return buildRevisionBriefFromAnalyses(results);
}

/**
 * Чипы источников для шапки диалога: только те analysis-агенты, чей результат
 * реально дал замечания. Порядок фиксирован и повторяет матрицу приоритетов
 * паспорта правок — «Непрерывность, Критик, Бета» (канон важнее драматургии).
 */
export function briefSources(brief: RevisionBrief): string[] {
  const sources: string[] = [];
  if (brief.continuityIssues.length > 0) sources.push(ANALYSIS_SOURCE_LABELS.continuityChecker);
  if (brief.weaknesses.length > 0 || brief.suggestions.length > 0) {
    sources.push(ANALYSIS_SOURCE_LABELS.critic);
  }
  if (brief.betaPoints.length > 0) sources.push(ANALYSIS_SOURCE_LABELS.betaReader);
  return sources;
}

/**
 * Вход ревизии: готовая сводка замечаний и разобранная критика (для гейта
 * качества). Один код для авто-прогона и ручной палитры.
 */
export function resolveRevisionInput(results: AnalysisResult[]): {
  summary: string;
  critique: CritiqueResult | null;
} {
  const brief = buildRevisionBriefFromAnalyses(results);
  const criticText = [...results].reverse().find(result => result.agentId === 'critic')?.text ?? '';
  return { summary: buildRevisionSummary(brief), critique: tryParseCritique(criticText) };
}

/** Критика из JSON-ответа агента, если это действительно CritiqueResult. */
export function tryParseCritique(text: string): CritiqueResult | null {
  const trimmed = (text || '').trim();
  if (!trimmed) return null;
  const parsed = tryParseJson(trimmed);
  const record = asRecord(parsed);
  return record && typeof record.pacingScore === 'number' ? (record as unknown as CritiqueResult) : null;
}

/** Общее количество замечаний в brief — для подписи «Замечания: N». */
export function briefItemCount(brief: RevisionBrief): number {
  return (
    brief.weaknesses.length +
    brief.suggestions.length +
    brief.continuityIssues.length +
    (brief.planGaps || []).length +
    brief.betaPoints.length
  );
}
