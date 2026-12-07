/**
 * Где используется агент: пресеты пайплайнов и переопределение книги.
 *
 * Нужен перед удалением своего агента: удалять этап «на живую» нельзя —
 * пайплайн останется с битой ссылкой (`agent-missing` в валидаторе), и прогон
 * будет деградировать. Поэтому удаление подтверждается с явным списком мест.
 *
 * Модуль читает оба стора через `getState()` внутри функции: обратный импорт
 * `usePipelineStore` → `useAgentStore` уже есть, и проверка не должна
 * выполняться на этапе инициализации модулей.
 */

import { useBookStore } from '../stores/useBookStore';
import { usePipelineStore } from '../stores/usePipelineStore';

/** Названия мест, где агент стоит этапом. Пустой массив — нигде не используется. */
export function agentUsageInPipelines(agentId: string): string[] {
  const places: string[] = [];
  for (const pipeline of usePipelineStore.getState().pipelines) {
    if (pipeline.stages.some(stage => stage.agentId === agentId)) places.push(pipeline.name);
  }
  const book = useBookStore.getState().currentBook;
  if (book?.pipeline?.stages.some(stage => stage.agentId === agentId)) {
    places.push(`книга «${book.title}»`);
  }
  return places;
}
