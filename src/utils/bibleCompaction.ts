import { Book } from '../types/book';
import { Character, EntitiesState, Item, Location, PlotLine } from '../types/entities';
import { BibleCompactionResult } from '../types/agent';
import type { DebugProbe } from '../types/debugProbe';
import type { StageModelRoute } from '../types/pipeline';
import {
  CompactableEntity,
  EntityKind,
  entityKindLabel,
  runBibleCompactor,
} from '../agents/runner';
import { DESCRIPTION_SUMMARY_LIMIT, LONG_DETAILS_LIMIT, mergeCanonFacts } from './entityFields';
import { errorMessage } from './jsonValue';
import { reportError } from './errorReporter';
import { isModelDebugOn, probeModelLabel, queueProbe } from './modelDebug';
import { describeStageRoute } from './stageModelRouting';

/**
 * ИИ-сжатие Библии мира (Путь B).
 *
 * Проза (`details`) сжимается, а проверяемые инварианты (`canonFacts`) и структура
 * (статус/владелец/локация) сохраняются: сжатие не должно лишать Контролёра
 * возможности ловить противоречия. Модуль не привязан к конкретному стору — записи
 * применяются через переданные мутаторы (`useBookStore`), а книга передаётся явно:
 * из неё берётся per-book промпт агента.
 */

/** Мутаторы сущностей: их одинаково реализуют оба стора Библии. */
export interface CompactionMutators {
  updateCharacter: (entity: Character) => void;
  updateLocation: (entity: Location) => void;
  updateItem: (entity: Item) => void;
  updatePlotLine: (entity: PlotLine) => void;
}

export interface CompactionTarget {
  type: EntityKind;
  entity: CompactableEntity;
}

interface CompactionProgress {
  /** Сколько сущностей уже обработано (включая текущую). */
  done: number;
  total: number;
  entityName: string;
}

export interface CompactionSummary {
  /** Сколько сущностей требовало сжатия. */
  total: number;
  /** Записано в книгу. */
  compacted: number;
  /**
   * Отложено в пробы режима отладки: книга не изменилась, результат ждёт
   * решения автора. Печатается отдельным счётчиком — «сжато 4, в очереди 2».
   */
  queued: number;
  failed: number;
  /** Прогон остановлен автором между сущностями (не ошибка). */
  stopped?: boolean;
}

/** Маркеры прерывания прогона пользователем — такие ошибки не «глотаем». */
const ABORT_MARKERS = ['прерван', 'отменен', 'отменён', 'aborted'];

function isAbortError(message?: string): boolean {
  if (!message) return false;
  const lower = message.toLowerCase();
  return ABORT_MARKERS.some(marker => lower.includes(marker));
}

/**
 * Нуждается ли сущность в сжатии: либо лор разросся, либо сводка перестала быть
 * короткой (в неё наслоились старые `[Обновление: …]` из прежних версий).
 */
export function needsCompaction(entity: CompactableEntity): boolean {
  const details = (entity.details || '').trim();
  if (details.length > LONG_DETAILS_LIMIT) return true;
  return (entity.description || '').trim().length > DESCRIPTION_SUMMARY_LIMIT;
}

/** Сущность уже сжата: есть свёрнутый лор и при этом короткая сводка. */
export function isCompacted(entity: CompactableEntity): boolean {
  return (
    (entity.details || '').trim().length > 0 &&
    (entity.description || '').trim().length <= DESCRIPTION_SUMMARY_LIMIT
  );
}

/** Собирает все сущности книги, требующие сжатия. */
export function collectCompactionTargets(entities: EntitiesState): CompactionTarget[] {
  const targets: CompactionTarget[] = [];
  for (const entity of entities.characters) {
    if (needsCompaction(entity)) targets.push({ type: 'character', entity });
  }
  for (const entity of entities.locations) {
    if (needsCompaction(entity)) targets.push({ type: 'location', entity });
  }
  for (const entity of entities.items) {
    if (needsCompaction(entity)) targets.push({ type: 'item', entity });
  }
  for (const entity of entities.plotLines) {
    if (needsCompaction(entity)) targets.push({ type: 'plotLine', entity });
  }
  return targets;
}

/**
 * Применяет результат сжатия к сущности. Пустые поля ответа не затирают данные:
 * если модель не вернула сводку или лор — сохраняем прежнее значение.
 */
export function applyCompactionResult<T extends CompactableEntity>(
  entity: T,
  result: BibleCompactionResult
): T {
  const description = result.description.trim() || entity.description;
  const details = result.details.trim() || entity.details || '';
  return {
    ...entity,
    description,
    details,
    canonFacts: mergeCanonFacts(entity.canonFacts, result.canonFacts),
  };
}

/** Текст инвариантов для пробы: одна строка на факт, как в карточке сущности. */
function factsText(entity: CompactableEntity): string {
  const facts = (entity.canonFacts || []).map(fact => fact.trim()).filter(Boolean);
  return facts.length > 0 ? facts.join('\n') : '—';
}

/**
 * Проба сжатия одной сущности — сборка из **уже полученного** ответа модели.
 *
 * Ничего не вызывает: сеть уже отработала, и повторный вызов здесь был бы
 * двойной оплатой. `rerun` — единственное место, где модель вызывается снова
 * (по кнопке «Повторить» с выбранной моделью).
 */
function compactionProbe(
  book: Book,
  type: EntityKind,
  entity: CompactableEntity,
  result: BibleCompactionResult,
  mutators: CompactionMutators,
  route?: StageModelRoute
): Omit<DebugProbe, 'id' | 'at'> {
  const next = applyCompactionResult(entity, result);
  const label = entityKindLabel(type);

  const apply = () => {
    switch (type) {
      case 'character':
        mutators.updateCharacter(next as Character);
        break;
      case 'location':
        mutators.updateLocation(next as Location);
        break;
      case 'item':
        mutators.updateItem(next as Item);
        break;
      case 'plotLine':
        mutators.updatePlotLine(next as PlotLine);
        break;
    }
  };

  return {
    agentId: 'bibleCompactor',
    agentName: 'Сжатие Библии',
    bookId: book.id,
    target: `${label}: ${entity.name}`,
    targetKey: `${type}:${entity.id}`,
    model: route ? describeStageRoute(route) : probeModelLabel('bibleCompactor'),
    fields: [
      { label: 'Описание', before: entity.description?.trim() || '—', after: next.description?.trim() || '—' },
      { label: 'Инварианты', before: factsText(entity), after: factsText(next) },
      { label: 'Лор', before: entity.details?.trim() || '—', after: next.details?.trim() || '—' },
    ],
    apply,
    rerun: async nextRoute =>
      compactionProbe(
        book,
        type,
        entity,
        await runBibleCompactor(book, entity, type, nextRoute),
        mutators,
        nextRoute
      ),
  };
}

/**
 * Последовательно прогоняет ИИ-сжатие по всем «разросшимся» сущностям книги и
 * применяет результаты через переданные мутаторы. Ошибка на одной сущности не
 * прерывает весь прогон (кроме прерывания пользователем) — она попадает в `failed`.
 *
 * Режим отладки меняет **только адрес результата**: при включённом сжатии ответ
 * уходит в очередь проб, а мутаторы не вызываются. Прогон от этого не встаёт —
 * очередь и есть пауза.
 */
export async function compactEntities(
  book: Book,
  mutators: CompactionMutators,
  onProgress?: (progress: CompactionProgress) => void,
  /**
   * `shouldStop` — мягкая остановка фонового прогона: между сущностями, а не
   * посреди запроса. Сжатие стало фоновой операцией (модалку можно закрыть),
   * и «Остановить» должно останавливать именно её, не обрывая текущий вызов.
   */
  options?: { shouldStop?: () => boolean }
): Promise<CompactionSummary> {
  const targets = collectCompactionTargets(book.entities);
  const debugOn = isModelDebugOn('bibleCompactor');
  let compacted = 0;
  let queued = 0;
  let failed = 0;
  let stopped = false;

  for (let i = 0; i < targets.length; i++) {
    if (options?.shouldStop?.()) {
      stopped = true;
      break;
    }
    const { type, entity } = targets[i];
    try {
      const result = await runBibleCompactor(book, entity, type);
      if (debugOn) {
        // Книга не меняется: результат ждёт решения в пробе.
        queueProbe(compactionProbe(book, type, entity, result, mutators));
        queued++;
      } else {
        const next = applyCompactionResult(entity, result);
        switch (type) {
          case 'character':
            mutators.updateCharacter(next as Character);
            break;
          case 'location':
            mutators.updateLocation(next as Location);
            break;
          case 'item':
            mutators.updateItem(next as Item);
            break;
          case 'plotLine':
            mutators.updatePlotLine(next as PlotLine);
            break;
        }
        compacted++;
      }
    } catch (err: unknown) {
      if (isAbortError(errorMessage(err, ''))) throw err;
      failed++;
      // Сбой одной сущности не рвёт проход и не требует диалога: след остаётся
      // в журнале ошибок, итог — в счётчике `failed` сводки.
      reportError(err, 'bibleCompaction', { silent: true });
    }
    onProgress?.({ done: i + 1, total: targets.length, entityName: entity.name });
  }

  return { total: targets.length, compacted, queued, failed, stopped };
}
