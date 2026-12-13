/**
 * Применение обновлений сущностей из диффа Хранителя мира.
 *
 * Чистые функции: стор книги остаётся единственным писателем (правило «второй
 * путь записи»), а правила провенанса живут здесь и покрыты тестами. Вынесено
 * из `useBookStore`, потому что шаг «обновить сюжетные линии» несёт больше
 * всего смысла: закрытие арки — это факт из текста, а не переключатель.
 *
 * Инварианты:
 *  - `resolutionChapter` и `resolutionSummary` пишутся только при переходе в
 *    закрытый статус и **больше не двигаются**: повторный дифф (перегенерация
 *    главы, повторный прогон «Мира») не переезжает главой закрытия вперёд;
 *  - `details` получает лор-заметку `[Гл. N] …` через `appendLore` — повторная
 *    заметка из той же главы не дублируется;
 *  - запись без единого фактического изменения не логируется и не трогает
 *    `lastUpdatedByChapter`.
 */

import { ExtractedEntityDiff } from '../types/agent';
import { EntityChangeLog } from '../types/book';
import { Character, Item, Location, PlotLine, isPlotLineClosedStatus } from '../types/entities';
import { generateId } from './ids';
import { appendLore, mergeCanonFacts, normalizeResolutionSummary } from './entityFields';
import { findScopedByName, findScopedEntityIndex } from './entityScope';
import { normalizeKey } from './strings';

/** Совпадают ли наборы фактов (порядок и дубли уже нормализованы `mergeCanonFacts`). */
function sameFacts(a?: string[], b?: string[]): boolean {
  const left = a || [];
  const right = b || [];
  if (left.length !== right.length) return false;
  return left.every((fact, index) => fact === right[index]);
}

interface PlotLineApplyResult {
  plotLines: PlotLine[];
  logs: EntityChangeLog[];
}

/**
 * Применяет `plotLinesToUpdate` к Библии. Закрытие линии фиксируется фактом:
 * статус, глава закрытия, «как именно закрыта» и лор-запись в `details`.
 */
export function applyPlotLineUpdates(
  plotLines: PlotLine[],
  updates: ExtractedEntityDiff['plotLinesToUpdate'],
  chapterNumber: number,
  now: number = Date.now(),
  storyId?: string
): PlotLineApplyResult {
  const next = [...plotLines];
  const logs: EntityChangeLog[] = [];

  for (const update of updates || []) {
    // В сборнике линия ищется внутри рассказа главы (или в общем каноне).
    const index = findScopedEntityIndex(next, update, storyId);
    if (index < 0) continue;
    const line = next[index];

    const alreadyClosed = isPlotLineClosedStatus(line.status);
    const closesNow = !alreadyClosed && isPlotLineClosedStatus(update.status);
    const summary = normalizeResolutionSummary(update.resolutionSummary);

    const canonFacts = mergeCanonFacts(line.canonFacts, update.canonFacts);
    const details = appendLore(line.details, update.progressNotes, chapterNumber);
    const status = alreadyClosed ? line.status : update.status || line.status;
    const resolutionChapter = alreadyClosed
      ? line.resolutionChapter
      : closesNow
        ? chapterNumber
        : line.resolutionChapter;
    const resolutionSummary = alreadyClosed
      ? line.resolutionSummary
      : closesNow
        ? summary
        : line.resolutionSummary;

    const statusChanged = status !== line.status;
    const substantive =
      statusChanged ||
      closesNow ||
      details !== line.details ||
      !sameFacts(canonFacts, line.canonFacts);
    // Повторный дифф без нового содержания не должен логироваться: иначе каждая
    // перегенерация главы добавляла бы «обновлено» в провенанс.
    if (!substantive) continue;

    next[index] = {
      ...line,
      status,
      canonFacts,
      details,
      resolutionChapter,
      resolutionSummary,
      lastUpdatedByChapter: chapterNumber,
    };

    const reason = closesNow
      ? summary || update.progressNotes?.trim() || `Линия закрыта в главе ${chapterNumber}`
      : update.progressNotes?.trim() || `Обновлена линия «${line.name}»`;
    logs.push({
      id: generateId(),
      entityType: 'plotLines',
      entityId: line.id,
      entityName: line.name,
      action: statusChanged ? 'status_changed' : 'updated',
      details: reason,
      timestamp: now,
    });
  }

  return { plotLines: next, logs };
}

interface ItemApplyResult {
  items: Item[];
  characters: Character[];
  logs: EntityChangeLog[];
}

/**
 * Применяет `itemsToUpdate`: статус, инварианты, а также передачу владельцу и
 * перемещение в локацию. Инвентарь персонажей держится в согласии с владельцем
 * предмета — иначе «меч перешёл к Виктору» остаётся только в карточке предмета.
 */
export function applyItemUpdates(
  items: Item[],
  updates: ExtractedEntityDiff['itemsToUpdate'],
  context: {
    characters: Character[];
    locations: Location[];
    chapterNumber: number;
    now?: number;
    /** Рассказ главы: владелец и место ищутся в его области. */
    storyId?: string;
  }
): ItemApplyResult {
  const nextItems = [...items];
  let nextCharacters = context.characters;
  const logs: EntityChangeLog[] = [];
  const now = context.now ?? Date.now();

  /** Убирает предмет из инвентаря всех персонажей, кроме нового владельца. */
  const detachFromOthers = (item: Item, keepOwnerId?: string) => {
    nextCharacters = nextCharacters.map(character => {
      if (character.id === keepOwnerId) return character;
      const inventory = character.inventory || [];
      const kept = inventory.filter(entry => entry !== item.id && normalizeKey(entry) !== normalizeKey(item.name));
      return kept.length === inventory.length ? character : { ...character, inventory: kept };
    });
  };

  for (const update of updates || []) {
    const index = findScopedEntityIndex(nextItems, update, context.storyId);
    if (index < 0) continue;
    const item = nextItems[index];

    const owner = findScopedByName(context.characters, update.newOwnerName, context.storyId);
    const location = findScopedByName(context.locations, update.newLocationName, context.storyId);

    const status = update.status || item.status;
    const canonFacts = mergeCanonFacts(item.canonFacts, update.canonFacts);
    const ownerId = owner ? owner.id : item.ownerId;
    const locationId = location ? location.id : item.locationId;

    const ownerChanged = Boolean(owner) && item.ownerId !== owner?.id;
    const locationChanged = Boolean(location) && item.locationId !== location?.id;
    const statusChanged = status !== item.status;
    if (!ownerChanged && !locationChanged && !statusChanged && sameFacts(canonFacts, item.canonFacts)) {
      continue;
    }

    if (ownerChanged || owner) detachFromOthers(item, owner?.id);
    if (owner) {
      nextCharacters = nextCharacters.map(character => {
        if (character.id !== owner.id) return character;
        const inventory = character.inventory || [];
        const hasItem = inventory.some(
          entry => entry === item.id || normalizeKey(entry) === normalizeKey(item.name)
        );
        return hasItem ? character : { ...character, inventory: [...inventory, item.name] };
      });
    }

    nextItems[index] = { ...item, status, canonFacts, ownerId, locationId };

    const reasons: string[] = [];
    if (ownerChanged) reasons.push(`перешёл к ${owner?.name}`);
    if (locationChanged) reasons.push(`находится в «${location?.name}»`);
    if (statusChanged) reasons.push(`статус: ${status}`);
    logs.push({
      id: generateId(),
      entityType: 'items',
      entityId: item.id,
      entityName: item.name,
      action: statusChanged ? 'status_changed' : 'updated',
      details: reasons.length > 0 ? `Предмет «${item.name}»: ${reasons.join(', ')}` : `Обновлён предмет «${item.name}»`,
      timestamp: now,
    });
  }

  return { items: nextItems, characters: nextCharacters, logs };
}
