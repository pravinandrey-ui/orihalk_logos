/** Планировщик одной главы: статичный и зависимый контуры. */

import { Book } from '../../types/book';
import { cleanGeneratedProse } from '../../utils/proseCleaner';
import { parseScenePlanLines } from '../../utils/scenePlan';
import type { ScenePlan } from '../../types/scenePlan';

import { callWithFallback } from './call';
import { getEffectiveAgentConfig, resolveAgentSystemPrompt, stageTemperature } from './config';
import { agentCallRoute, type CallRoute } from '../../utils/stageModelRouting';
import { buildOutlinerUserPrompt, splitPlanTitle, withTitleDirective } from './promptBuilders';
import type { TokenHandler } from './context';

/* ------------------------------------------------------------------ */
/* Планировщик одной главы + зависимые/статические контуры             */
/* ------------------------------------------------------------------ */

/**
 * План одной главы. Опционально принимает результат предыдущей главы
 * (priorResult) — так строится зависимая цепочка «глава N из главы N-1».
 */
export async function runChapterPlanner(
  book: Book,
  targetChapterNumber: number,
  onToken?: TokenHandler,
  priorResult?: string,
  /** Маршрут модели этапа: он важнее маршрута «по агенту». */
  route?: CallRoute | null,
  /** Указание на прогон: сессионное, в книгу не пишется. */
  runDirective?: string
): Promise<{ title: string; plan: string; scenePlan?: ScenePlan }> {
  const agent = getEffectiveAgentConfig('outliner', book);
  const userPrompt = buildOutlinerUserPrompt(
    book,
    targetChapterNumber,
    priorResult,
    runDirective
  );

  const raw = await callWithFallback(
    resolveAgentSystemPrompt(agent, book),
    withTitleDirective(resolveAgentSystemPrompt(agent, book), userPrompt),
    // Тон этапа действует и здесь: ручной запуск плана и прогон обязаны
    // отвечать одной температурой, иначе «тон под книгу» работал в одном канале.
    stageTemperature(agent, route),
    false,
    agent.name,
    onToken,
    agent.maxTokens,
    route ?? agentCallRoute(agent.id, book),
    book.id,
    // Этап плана — не диалог: прошлые обмены агента не подмешиваются.
    { reuseContext: false }
  );
  const parsed = splitPlanTitle(cleanGeneratedProse(raw));
  const scenePlan = parseScenePlanLines(parsed.plan);
  return { ...parsed, ...(scenePlan ? { scenePlan } : {}) };
}

export interface OutlineChapter {
  number: number;
  title: string;
  plan: string;
}

/** Статичный контур: каждый план строится независимо (по одному вызову на главу). */
export async function runStaticOutline(
  book: Book,
  startNumber: number,
  count: number,
  onToken?: TokenHandler
): Promise<OutlineChapter[]> {
  const result: OutlineChapter[] = [];
  for (let i = 0; i < count; i++) {
    const n = startNumber + i;
    const { title, plan } = await runChapterPlanner(book, n, onToken);
    result.push({
      number: n,
      title: title || book.chapters.find(ch => ch.number === n)?.title || `Глава ${n}`,
      plan,
    });
  }
  return result;
}

/** Зависимая цепочка: план главы N строится из результата главы N-1. */
export async function runDependentOutline(
  book: Book,
  startNumber: number,
  count: number,
  onToken?: TokenHandler
): Promise<OutlineChapter[]> {
  const result: OutlineChapter[] = [];
  let carry = '';
  for (let i = 0; i < count; i++) {
    const n = startNumber + i;
    const { title, plan } = await runChapterPlanner(book, n, onToken, carry || undefined);
    result.push({
      number: n,
      title: title || book.chapters.find(ch => ch.number === n)?.title || `Глава ${n}`,
      plan,
    });
    // Итог текущей главы становится ориентиром для следующей.
    carry = plan;
  }
  return result;
}
