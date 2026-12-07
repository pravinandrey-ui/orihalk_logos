import type { Chapter } from '../../types/book';
import type { ChapterStageKind } from '../../types/analysis';
import type { TextProposalState } from './workspaceTypes';

/**
 * Предложение текста от агента, чей результат ещё не записан в книгу.
 *
 * Собирается в одном месте, потому что у предложения три обязательных факта, и
 * все три добываются **на старте** запуска:
 *  - глава (`chapterId`) — ответ пишется в неё, даже если автор успел открыть
 *    другую;
 *  - версия её текста (`run.textUpdatedAt`) — по ней `updateChapterContent`
 *    решает, порождён ли новый текст этим прогоном;
 *  - отметка шага (`markStage`) — ставится при применении, а не при ответе.
 *
 * Второй сборщик в другом обработчике разошёлся бы ровно на одном из них, и
 * тогда ответ уехал бы в чужую главу или закрыл бы шаг без текста.
 */
export function proposalForAgentRun(args: {
  agentId: string;
  agentName: string;
  text: string;
  chapter: Chapter | undefined;
  kind: ChapterStageKind;
  markStage?: TextProposalState['markStage'];
  suggestedTitle?: string;
  summary?: string;
  continuationSuggestions?: string[];
}): TextProposalState {
  const { agentId, agentName, text, chapter, kind, ...rest } = args;
  return {
    agentId,
    agentName,
    proposedText: text,
    chapterId: chapter?.id ?? '',
    ...rest,
    run: { agentId, kind, textUpdatedAt: chapter?.contentUpdatedAt },
  };
}
