import type { Book } from '../../types/book';
import type { CallRoute } from '../../utils/stageModelRouting';
import { cleanGeneratedProse } from '../../utils/proseCleaner';
import { STAGE_CALL, callWithFallback } from './call';
import { agentCallRoute } from '../../utils/stageModelRouting';
import { getEffectiveAgentConfig, resolveAgentSystemPrompt, stageTemperature } from './config';
import type { TokenHandler } from './context';
import { buildProofreaderUserPrompt } from './promptBuilders';

/**
 * Корректор: последний проход по тексту главы.
 *
 * Отделён от редактора намеренно — только механика (орфография, пунктуация,
 * согласование). Системный промпт живёт в `prompts/meta/proofreader.ts`;
 * user-промпт — просто текст главы: стиль, жанр и аудитория на корректуру не
 * влияют, а лишний контекст только сбивает модель.
 *
 * Канал и модель — те же, что у книги: отдельного «тихого» маршрута у корректора
 * нет, выбранный канал не подменяется.
 */
export async function runProofreader(
  book: Book,
  chapterContent: string,
  onToken?: TokenHandler,
  route?: CallRoute | null
): Promise<string> {
  const agent = getEffectiveAgentConfig('proofreader', book);
  const userPrompt = buildProofreaderUserPrompt(chapterContent);

  const raw = await callWithFallback(
    resolveAgentSystemPrompt(agent, book),
    userPrompt,
    stageTemperature(agent, route),
    false,
    agent.name,
    onToken,
    agent.maxTokens,
    route ?? agentCallRoute(agent.id, book),
    book.id,
    STAGE_CALL
  );
  return cleanGeneratedProse(raw);
}
