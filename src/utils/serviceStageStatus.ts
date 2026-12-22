/**
 * Статус служебного этапа — чистый предикат по провенансу документа.
 *
 * Второго учёта нет: паспорт главы читается по `chapter.summary`, компактор — по
 * `book.lastCompactedChapter`, финализатор — по `book.finaleConfig.lastPlan`.
 * У аудитора финала поля провенанса в схеме книги нет (`finaleConfig.lastAudit`
 * упомянут в доке, но в типах отсутствует), поэтому он всегда `idle` — это не
 * отрицательный статус, а «факта нет». Добавление поля — изменение схемы книги,
 * вне этой итерации.
 *
 * Ручной итог главы считается паспортом — так же, как ручной план считается
 * этапом «План» (`utils/stageStatus.ts`): статус читается по факту документа, а
 * не по тому, кто его записал. Решение зафиксировано здесь, чтобы не спорить
 * дважды.
 *
 * Иконка сюда не входит: `src/utils` не импортирует компоненты (ESLint).
 * Её добавляет `usePipelineView` из `components/workspace/serviceAgentIcons`.
 */
import type { MetaAgentId } from '../types/agent';
import type { Book, Chapter } from '../types/book';
import { SERVICE_AGENT_BY_ID, serviceAgentInfo } from '../data/serviceAgents';
import { hasBookFinale } from '../data/workTypes';

type ServiceStageState = 'done' | 'idle' | 'waiting';

export interface ServiceStageRow {
  id: MetaAgentId;
  label: string;
  /** Когда срабатывает — из реестра `data/serviceAgents.ts`. */
  when: string;
  state: ServiceStageState;
}

/** Служебные этапы, у которых есть провенанс в документе. */
const SERVICE_STAGE_IDS: MetaAgentId[] = [
  'chapterMeta',
  'bibleCompactor',
  'finalizer',
  'finaleAuditor',
];

/**
 * Этапы финала книги. У сборника их не бывает вовсе (`hasBookFinale === false`:
 * рамку сборника держат промпты набора, машинерии финала нет) — это не «нет
 * провенанса», а «этапа не существует», поэтому строки не показываем, вместо
 * того чтобы вечно держать их в `idle`.
 */
const FINALE_STAGE_IDS = new Set<MetaAgentId>(['finalizer', 'finaleAuditor']);

function isServiceStageDone(
  id: MetaAgentId,
  book: Book | null,
  chapter: Chapter | undefined
): boolean {
  switch (id) {
    case 'chapterMeta':
      // Ручной итог — тот же паспорт: читаем факт документа, не автора записи.
      return !!chapter?.summary?.trim() && !chapter.summaryStale;
    case 'bibleCompactor':
      return book?.lastCompactedChapter != null;
    case 'finalizer':
      return !!book?.finaleConfig?.lastPlan;
    case 'finaleAuditor':
      return false;
    default:
      return false;
  }
}

/**
 * Строки группы «Служебные · авто» для списка этапов рабочей зоны.
 *
 * `pendingAgentId` — этап, на котором встал прогон: строка становится `waiting`
 * и подсвечивается тем же тоном, что и чипсы прогона.
 */
export function serviceStagesForView(args: {
  book: Book | null;
  chapter: Chapter | undefined;
  pendingAgentId?: MetaAgentId | null;
}): ServiceStageRow[] {
  const { book, chapter, pendingAgentId } = args;
  const finaleAvailable = hasBookFinale(book);

  return SERVICE_STAGE_IDS.filter(id => finaleAvailable || !FINALE_STAGE_IDS.has(id)).map(id => {
    const state: ServiceStageState =
      pendingAgentId === id ? 'waiting' : isServiceStageDone(id, book, chapter) ? 'done' : 'idle';

    return {
      id,
      label: serviceAgentInfo(id).name,
      when: SERVICE_AGENT_BY_ID[id]?.when ?? '',
      state,
    };
  });
}
