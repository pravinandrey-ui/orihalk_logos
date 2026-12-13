/** Эффективный конфиг агента: per-book override и подстановка переменных в системный промпт. */

import { AgentConfig } from '../../types/agent';
import { Book } from '../../types/book';
import { resolvePromptSetId } from '../../data/workTypes';
import { missingAgentMessage } from '../../data/errorMessages';
import { useAgentStore } from '../../stores/useAgentStore';
import { resolvePromptVariables } from '../../utils/chapterVolume';
import { applyPromptVariables } from '../../utils/promptVariables';
import { resolveBookPipeline } from '../../utils/pipelineResolve';
import { applyHumanizationLevel, resolveHumanizationLevel } from '../../utils/humanizationLevel';

/**
 * Конфиг агента с учётом per-book переопределения промпта из пайплайна книги
 * (адаптация промптов в мастере/конструкторе). Глобальные дефолты не меняются.
 *
 * Книга **обязательна**: забытая книга раньше молча давала дефолтный промпт,
 * и override терялся (живой баг «Мастера ревизии»). Теперь «забыл книгу» —
 * ошибка компиляции, а не тихая деградация промпта.
 *
 * Два чтения вместо одного: `findEffectiveAgentConfig` — терпимое (его зовут
 * оценка стоимости, провенанс и сборщик промпта этапа, где отсутствие агента
 * легально), `getEffectiveAgentConfig` — строгое, для мест, где агент обязан
 * быть. Тихое `undefined` под видом `AgentConfig` было миной: тип обещал
 * агента, а вызов падал позже и в другом месте.
 */
export function findEffectiveAgentConfig(agentId: string, book: Book): AgentConfig | undefined {
  // Набор промптов выбирает тип книги: у сборника свой комплект текстов, и
  // правка базового набора его не меняет.
  const base = useAgentStore.getState().getConfig(agentId, resolvePromptSetId(book));
  if (!base) return undefined;

  // Приоритет: override книги → override активного пресета → дефолт агента.
  // Раньше читался только `book.pipeline`, поэтому override глобального пресета
  // молча игнорировался, а оценка стоимости (`estimateStageCost`) считала по
  // другому промпту — расхождение оценка/прогон.
  const bookOverride = book.pipeline?.stages.find(s => s.agentId === agentId)?.systemPromptOverride;
  const override =
    bookOverride || resolveBookPipeline(book).stages.find(s => s.agentId === agentId)?.systemPromptOverride;
  if (override) return { ...base, systemPrompt: override };
  return base;
}

/**
 * Конфиг агента, который обязан существовать в наборе его типа книги.
 * Удалённый или неизвестный агент — понятная ошибка с id и набором, а не
 * падение в глубине вызова: «обновите пайплайн» говорит, что делать.
 */
export function getEffectiveAgentConfig(agentId: string, book: Book): AgentConfig {
  const config = findEffectiveAgentConfig(agentId, book);
  if (!config) throw new Error(missingAgentMessage(agentId, resolvePromptSetId(book)));
  return config;
}

/**
 * Температура этапа: переопределение книги (`PipelineStage.temperature` в
 * маршруте) важнее конфига агента.
 *
 * Почему не в конфиге агента: конфиг принадлежит набору промптов и общий для
 * всех книг, а «тон под книгу» — решение автора в мастере. Маршрут этапа — уже
 * существующее место, где этап говорит, как он работает, поэтому правка живёт
 * там и не заводит второго пути записи.
 *
 * Живёт рядом с конфигом: правило одно для всех раннеров (проза, план,
 * редактура, ревизия), иначе один из них снова возьмёт `agent.temperature` и
 * разойдётся с ручным запуском.
 */
export function stageTemperature(
  agent: { temperature: number },
  route?: { temperature?: number } | null
): number {
  return route?.temperature ?? agent.temperature;
}

/**
 * Системный промпт агента с подставленными «книжными» величинами.
 *
 * Единственная точка подстановки `{{chapterWords}}` / `{{chapterWordMin}}` /
 * `{{chapterWordMax}}` / `{{chapterCount}}` и прочих: цифры резолвятся из
 * `utils/chapterVolume.ts`. Незнакомые `{{…}}` остаются как есть.
 *
 * Дефолтные наборы (`prompts/builtin|meta|sets`) плейсхолдеров больше не несут —
 * подстановка нужна только для `systemPromptOverride` книги или своего агента,
 * где автор вправе писать `{{…}}` сам. Это и есть граница: дефолт статичен
 * (prompt cache), пользовательский текст интерполируется.
 */
export function resolveAgentSystemPrompt(
  config: AgentConfig | undefined | null,
  book: Book
): string {
  const source = config?.systemPrompt ?? '';
  if (!source) return source;
  // Интенсивность гуманизации: «выкл» снимает общий анти-AI блок и правило
  // критика. Жанровые правки остаются — это качество жанра, а не режим.
  const withLevel = applyHumanizationLevel(source, resolveHumanizationLevel(book));
  return applyPromptVariables(withLevel, resolvePromptVariables(book));
}
