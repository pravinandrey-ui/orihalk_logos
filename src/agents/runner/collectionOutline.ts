/**
 * «Архитектор сборника»: структура рассказов при создании книги.
 *
 * Отличие от книжного архитектора — форма ответа: не список глав, а рассказы с
 * темами и планами глав внутри. Формат базового набора не трогается, поэтому
 * разбор живёт отдельно (`agents/collectionOutlineSchema`), а вызывается тот же
 * `bookArchitect` — но с промптом набора сборника (`resolvePromptSetId`).
 *
 * Деградация безопасная: если модель не ответила или ответ не разобрался,
 * возвращаются заготовки рассказов — сборник создаётся и остаётся редактируемым.
 */
import type { Book } from '../../types/book';
import { cleanGeneratedProse } from '../../utils/proseCleaner';
import { extractJsonObject } from '../../utils/jsonExtract';
import { normalizeChapterTitle } from '../../utils/chapterTitle';
import { fallbackStoryTitle } from '../../utils/storyStructure';
import { normalizeChaptersPerStory, normalizeStoryCount } from '../../utils/collectionDefaults';
import {
  parseCollectionOutline,
  type CollectionStoryOutline,
} from '../collectionOutlineSchema';

import { callWithFallback } from './call';
import { agentCallRoute } from '../../utils/stageModelRouting';
import { getEffectiveAgentConfig, resolveAgentSystemPrompt } from './config';
import { buildCollectionArchitectUserPrompt } from './promptBuilders';
import type { TokenHandler } from './context';

/** Заготовки рассказов: один рассказ = N глав с пустым планом. */
export function collectionPlaceholderOutline(
  storyCount: number,
  chaptersPerStory: number
): CollectionStoryOutline[] {
  const stories = normalizeStoryCount(storyCount);
  const chapters = normalizeChaptersPerStory(chaptersPerStory);
  return Array.from({ length: stories }, (_, storyIndex) => ({
    title: fallbackStoryTitle(storyIndex + 1),
    theme: '',
    chapters: Array.from({ length: chapters }, (_, chapterIndex) => ({
      title: normalizeChapterTitle('', `Глава ${chapterIndex + 1}`),
      plan: '',
    })),
  }));
}

/**
 * Просит «Архитектора книги» (набор сборника) построить рассказы с темами и
 * планами глав. Никогда не бросает на разборе ответа: непригодный ответ
 * заменяется заготовками, чтобы мастер не показывал ошибку создания сборника.
 */
export async function runCollectionArchitect(
  book: Book,
  storyCount: number,
  chaptersPerStory: number,
  onToken?: TokenHandler
): Promise<CollectionStoryOutline[]> {
  const fallback = collectionPlaceholderOutline(storyCount, chaptersPerStory);
  const stories = normalizeStoryCount(storyCount);
  const chapters = normalizeChaptersPerStory(chaptersPerStory);

  const agent = getEffectiveAgentConfig('bookArchitect', book);
  // Текст задания собирает билдер (`promptBuilders`): его проверяет тест без
  // вызова API, и рамка сборника приходит тем же контекстом, что и в прогоне.
  const userPrompt = buildCollectionArchitectUserPrompt(book, stories, chapters);

  try {
    const raw = await callWithFallback(
      resolveAgentSystemPrompt(agent, book),
      userPrompt,
      agent.temperature,
      true,
      agent.name,
      onToken,
      agent.maxTokens,
      agentCallRoute(agent.id, book),
      book.id
    );
    const parsed = parseCollectionOutline(extractJsonObject(cleanGeneratedProse(raw)), {
      storyCount: stories,
      chaptersPerStory: chapters,
    });
    return parsed.length > 0 ? parsed : fallback;
  } catch {
    return fallback;
  }
}
