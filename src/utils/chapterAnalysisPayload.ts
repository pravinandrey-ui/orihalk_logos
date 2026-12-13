/**
 * Персистентность замечаний analysis-агентов в главе.
 *
 * Результаты Критика, беты и Непрерывности раньше жили только в React-состоянии
 * (`useAgentRunState`) и `useRunStore.chapterInsights`: после перезагрузки их не
 * было, и ревизию нельзя было повторить по тем же замечаниям без нового
 * оплаченного вызова. Теперь они сохраняются в `Chapter.analysisPayload` вместе
 * с книгой (и уезжают в бэкап как часть документа).
 *
 * Это не канон: payload — сырой ответ агента для повтора ревизии, а не факт
 * мира. Поэтому никакой миграции нет, поле опциональное, а размер ограничен:
 * длинный ответ в «паспорт правок» всё равно не влезет, а книга не должна расти
 * на мегабайты.
 */

import type { ChapterAnalysisPayload } from '../types/chapter';
import {
  AnalysisResult,
  RevisionBriefState,
  buildRevisionBriefFromAnalyses,
  buildRevisionBriefFromState,
} from './revisionBrief';
import { isRevisionBriefEmpty, type RevisionBrief } from '../types/revision';

/**
 * Потолок одного текстового поля payload (32 КБ). Ответ длиннее обрезается с
 * пометкой: сохранённые замечания должны остаться читаемыми, а не превратиться
 * в «первые 32 КБ JSON без конца».
 */
export const ANALYSIS_PAYLOAD_FIELD_LIMIT = 32 * 1024;

/** Патч payload: поля ответов и версия текста; `updatedAt` ставит слияние. */
export type ChapterAnalysisPayloadPatch = Partial<
  Pick<ChapterAnalysisPayload, 'critic' | 'beta' | 'continuity' | 'custom' | 'textUpdatedAt'>
>;

/** Пометка об обрезке входит в лимит поля, а не лежит сверх него. */
function truncationNote(kept: number, total: number): string {
  return `\n\n…[ответ обрезан при сохранении: ${kept} из ${total} символов]`;
}

/** Обрезает текст поля до лимита, сохраняя пометку о том, что ответ неполный. */
export function limitAnalysisPayloadField(text: string): string {
  const value = String(text ?? '');
  if (value.length <= ANALYSIS_PAYLOAD_FIELD_LIMIT) return value;
  // Длина пометки зависит от числа сохранённых символов, поэтому считаем два
  // раза: второй проход уточняет число, первый гарантирует место под пометку.
  let kept = ANALYSIS_PAYLOAD_FIELD_LIMIT - truncationNote(0, value.length).length;
  kept = ANALYSIS_PAYLOAD_FIELD_LIMIT - truncationNote(kept, value.length).length;
  return value.slice(0, kept) + truncationNote(kept, value.length);
}

/**
 * Слияние патча с уже сохранёнными ответами: новые поля важнее старых, пустые
 * снимаются, каждое текстовое поле проходит лимит. `updatedAt` всегда свежий.
 */
export function mergeChapterAnalysisPayload(
  current: ChapterAnalysisPayload | undefined,
  patch: ChapterAnalysisPayloadPatch
): ChapterAnalysisPayload {
  const next: ChapterAnalysisPayload = { ...(current ?? {}), ...patch, updatedAt: Date.now() };
  if (patch.custom !== undefined) {
    const merged: Record<string, string> = { ...(current?.custom ?? {}) };
    for (const [agentId, text] of Object.entries(patch.custom)) {
      const limited = limitAnalysisPayloadField(text);
      if (limited.trim()) merged[agentId] = limited;
      else delete merged[agentId];
    }
    if (Object.keys(merged).length > 0) next.custom = merged;
    else delete next.custom;
  }
  const stamps = {
    critic: 'criticTextUpdatedAt',
    beta: 'betaTextUpdatedAt',
    continuity: 'continuityTextUpdatedAt',
  } as const;
  for (const key of ['critic', 'beta', 'continuity'] as const) {
    const value = next[key];
    // Поле пришло этим патчем — обновляем только его версию, а не общий штамп:
    // иначе старые замечания критика выглядели бы свежими после прогона беты.
    if (patch[key] !== undefined) {
      next[stamps[key]] = patch.textUpdatedAt ?? next[stamps[key]] ?? Date.now();
    }
    if (value === undefined) continue;
    const limited = limitAnalysisPayloadField(value);
    // Пустой ответ — это «замечаний нет», а не пустое поле в документе.
    if (!limited.trim()) {
      delete next[key];
      continue;
    }
    next[key] = limited;
  }
  return next;
}

/** Соответствие analysis-агента полю payload. Свои агенты сюда не входят. */
const FIELD_BY_AGENT: Record<string, 'critic' | 'beta' | 'continuity'> = {
  critic: 'critic',
  betaReader: 'beta',
  continuityChecker: 'continuity',
};

/** Поле payload для агента; `null` — результата этого агента мы не храним. */
export function analysisPayloadFieldForAgent(
  agentId: string
): 'critic' | 'beta' | 'continuity' | null {
  return FIELD_BY_AGENT[agentId] ?? null;
}

/**
 * Патч payload из результатов analysis-этапов. `textUpdatedAt` берётся явно
 * (версия главы на момент запуска) или из последнего результата, где он есть.
 * `null` — сохранять нечего (ни одного известного агента с текстом).
 */
export function analysisPayloadPatchFromResults(
  results: AnalysisResult[],
  textUpdatedAt?: number
): ChapterAnalysisPayloadPatch | null {
  const patch: ChapterAnalysisPayloadPatch = {};
  let touched = false;
  for (const result of results) {
    const field = analysisPayloadFieldForAgent(result.agentId);
    const text = (result.text ?? '').trim();
    if (!field || !text) continue;
    patch[field] = text;
    touched = true;
  }
  if (!touched) return null;
  const version =
    textUpdatedAt ??
    [...results].reverse().find(result => result.textUpdatedAt !== undefined)?.textUpdatedAt;
  if (version !== undefined) patch.textUpdatedAt = version;
  return patch;
}

/** Результаты analysis-агентов из сохранённого payload в форме авто-прогона. */
export function analysisResultsFromPayload(
  payload: ChapterAnalysisPayload | undefined
): AnalysisResult[] {
  if (!payload) return [];
  const results: AnalysisResult[] = [];
  for (const [agentId, field] of [
    ['critic', 'critic'],
    ['betaReader', 'beta'],
    ['continuityChecker', 'continuity'],
  ] as const) {
    const text = (payload[field] ?? '').trim();
    if (!text) continue;
    results.push({ agentId, text, textUpdatedAt: payload.textUpdatedAt });
  }
  return results;
}

/** «Паспорт правок» из сохранённых ответов: фолбэк, когда сессия пуста. */
export function buildRevisionBriefFromPayload(
  payload: ChapterAnalysisPayload | undefined
): RevisionBrief {
  return buildRevisionBriefFromAnalyses(analysisResultsFromPayload(payload));
}

/**
 * Паспорт для палитры агентов: свежее состояние сессии важнее сохранённого
 * ответа. Сессия пуста (например, после перезагрузки) — собираем из payload
 * целевой главы, чтобы не платить за повторный анализ.
 */
export function buildPaletteRevisionBrief(
  state: RevisionBriefState,
  payload: ChapterAnalysisPayload | undefined
): RevisionBrief {
  const fromState = buildRevisionBriefFromState(state);
  return isRevisionBriefEmpty(fromState) ? buildRevisionBriefFromPayload(payload) : fromState;
}
