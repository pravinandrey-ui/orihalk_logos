/**
 * Слияние диффа Хранителя мира с Библией — чистые функции.
 *
 * Вынесено из `stores/useBookStore.ts` (самый крупный экшен стора): там остался
 * только «путь записи» — снимок, вызов слияния, сохранение, `set`. Правила
 * слияния покрываются юнит-тестами без поднятия стора, а бюджет файла стора
 * освобождается под новые экшены провенанса.
 *
 * Инварианты те же, что были в сторе:
 *  - массивы копируются: снимок для отмены не должен «поехать» вместе с ними;
 *  - `description` не растёт — новые факты идут в `canonFacts`, лор в `details`;
 *  - закрытие арок и передача предметов живут в правилах `entityDiffApply.ts`.
 */

import { ExtractedEntityDiff } from '../types/agent';
import { EntityChangeLog } from '../types/book';
import { Character, EntitiesState, Item, Location, PlotLine } from '../types/entities';
import type { CharacterHistoryEntry } from '../types/characterHistory';
import { appendLore, mergeCanonFacts } from './entityFields';
import { applyItemUpdates, applyPlotLineUpdates } from './entityDiffApply';
import { findScopedByName, findScopedEntityIndex } from './entityScope';
import { generateId } from './ids';

/** Снимок Библии перед последним применением изменений мира (шаг отмены). */
export interface EntityApplySnapshot {
  bookId: string;
  chapterId: string;
  entities: EntitiesState;
  characterHistory?: CharacterHistoryEntry[];
  bibleUpdatedAt?: number;
  bibleActualizedThroughChapter?: number;
  bibleActualizedChapterIds?: string[];
  /** Лог изменений и эмоциональный балл главы — их тоже откатываем. */
  chapterEntitiesChanged: EntityChangeLog[];
  chapterEmotionalScore?: number;
}

/** Копия Библии: снимок отмены не должен делить массивы с новой версией. */
export function cloneEntities(entities: EntitiesState): EntitiesState {
  return {
    characters: [...entities.characters],
    locations: [...entities.locations],
    items: [...entities.items],
    plotLines: [...entities.plotLines],
  };
}

interface MergeEntitiesMeta {
  /** Номер главы, из которой пришёл дифф (провенанс сущностей). */
  chapterNumber: number;
  /**
   * Рассказ главы в сборнике. Новые сущности получают его как метку области, а
   * совпадение по имени ищется только в нём или в общем каноне.
   */
  storyId?: string;
  /** Момент записи: один timestamp на весь дифф. */
  now?: number;
}

interface MergeEntitiesResult {
  entities: EntitiesState;
  /** Журнал изменений главы — пустой, если дифф ничего не поменял. */
  logs: EntityChangeLog[];
}

/**
 * Применяет дифф к Библии. Возвращает новое состояние и журнал изменений:
 * стор дописывает журнал в главу и обновляет маркеры актуализации.
 */
export function mergeEntities(
  entities: EntitiesState,
  diff: ExtractedEntityDiff,
  meta: MergeEntitiesMeta
): MergeEntitiesResult {
  const characters: Character[] = [...entities.characters];
  const locations: Location[] = [...entities.locations];
  const items: Item[] = [...entities.items];
  const plotLines: PlotLine[] = [...entities.plotLines];
  const { chapterNumber, storyId } = meta;
  // Метка области: в сборнике сущность принадлежит рассказу главы, у книги —
  // общему канону (поля нет, чтобы не менять отлаженные данные).
  const scope = storyId ? { storyId } : {};
  const logs: EntityChangeLog[] = [];
  const now = meta.now ?? Date.now();

  // 1. Создать персонажей. Имя, которое уже есть в области, не дублируем:
  // модель иногда присылает «создать» вместо «обновить», и в Библии появлялся
  // второй Ивар с пустой историей.
  for (const charData of diff.charactersToCreate || []) {
    if (findScopedByName(characters, charData.name, storyId)) continue;
    const newChar: Character = {
      id: generateId(),
      name: charData.name,
      description: charData.description,
      status: charData.status || 'active',
      location: charData.location,
      ...(charData.appearance?.trim() ? { appearance: charData.appearance.trim() } : {}),
      ...(charData.personality?.trim() ? { personality: charData.personality.trim() } : {}),
      ...(charData.position?.trim() ? { position: charData.position.trim() } : {}),
      ...(typeof charData.age === 'number' && charData.age > 0 ? { age: charData.age } : {}),
      inventory: charData.inventory || [],
      goals: charData.goals,
      fears: charData.fears,
      canonFacts: mergeCanonFacts(undefined, charData.canonFacts),
      details: charData.details || '',
      importance: charData.importance,
      lastUpdatedByChapter: chapterNumber,
      ...scope,
    };
    characters.push(newChar);
    logs.push({
      id: generateId(),
      entityType: 'characters',
      entityId: newChar.id,
      entityName: newChar.name,
      action: 'created',
      details: `Создан персонаж: ${newChar.name} (${newChar.description})`,
      timestamp: now,
    });
  }

  // 2. Обновить персонажей
  for (const update of diff.charactersToUpdate || []) {
    const index = findScopedEntityIndex(characters, update, storyId);
    if (index < 0) continue;
    const char = characters[index];
    let updatedInv = [...(char.inventory || [])];
    if (update.addedInventory) {
      updatedInv = Array.from(new Set([...updatedInv, ...update.addedInventory]));
    }
    if (update.removedInventory) {
      updatedInv = updatedInv.filter(inv => !update.removedInventory!.includes(inv));
    }

    // «Остановка роста» (Путь B): `description` — короткая сводка и не растёт.
    // Новые инварианты идут в `canonFacts` (с дедупом), лор-заметка — в `details`.
    const nextAppearance =
      update.appearance !== undefined ? update.appearance.trim() || undefined : char.appearance;
    const nextPersonality =
      update.personality !== undefined
        ? update.personality.trim() || undefined
        : char.personality;
    const nextPosition =
      update.position !== undefined ? update.position.trim() || undefined : char.position;
    const nextAge =
      typeof update.age === 'number' && update.age > 0 ? Math.round(update.age) : char.age;
    characters[index] = {
      ...char,
      status: update.status || char.status,
      location: update.location || char.location,
      ...(nextAppearance !== undefined ? { appearance: nextAppearance } : {}),
      ...(nextPersonality !== undefined ? { personality: nextPersonality } : {}),
      ...(nextPosition !== undefined ? { position: nextPosition } : {}),
      ...(nextAge !== undefined ? { age: nextAge } : {}),
      inventory: updatedInv,
      canonFacts: mergeCanonFacts(char.canonFacts, update.canonFacts),
      details: appendLore(char.details, update.descriptionUpdate, chapterNumber),
      lastUpdatedByChapter: chapterNumber,
    };

    logs.push({
      id: generateId(),
      entityType: 'characters',
      entityId: char.id,
      entityName: char.name,
      action: update.status !== char.status ? 'status_changed' : 'updated',
      details: update.statusChangeReason || `Обновлены данные персонажа ${char.name}`,
      timestamp: now,
    });
  }

  // 3. Создать локации (дубль по имени в той же области пропускаем).
  for (const locData of diff.locationsToCreate || []) {
    if (findScopedByName(locations, locData.name, storyId)) continue;
    const newLoc: Location = {
      id: generateId(),
      name: locData.name,
      description: locData.description,
      status: locData.status || 'active',
      canonFacts: mergeCanonFacts(undefined, locData.canonFacts),
      details: locData.details || '',
      importance: locData.importance,
      lastUpdatedByChapter: chapterNumber,
      ...scope,
    };
    locations.push(newLoc);
    logs.push({
      id: generateId(),
      entityType: 'locations',
      entityId: newLoc.id,
      entityName: newLoc.name,
      action: 'created',
      details: `Открыта локация: ${newLoc.name}`,
      timestamp: now,
    });
  }

  // 4. Обновить локации
  for (const update of diff.locationsToUpdate || []) {
    const index = findScopedEntityIndex(locations, update, storyId);
    if (index < 0) continue;
    const loc = locations[index];
    locations[index] = {
      ...loc,
      status: update.status || loc.status,
      canonFacts: mergeCanonFacts(loc.canonFacts, update.canonFacts),
      details: appendLore(loc.details, update.descriptionUpdate, chapterNumber),
      lastUpdatedByChapter: chapterNumber,
    };
    logs.push({
      id: generateId(),
      entityType: 'locations',
      entityId: loc.id,
      entityName: loc.name,
      action: 'updated',
      details: `Обновлена локация ${loc.name}`,
      timestamp: now,
    });
  }

  // 5. Создать предметы (дубль по имени пропускаем, локация — по названию).
  for (const itemData of diff.itemsToCreate || []) {
    if (findScopedByName(items, itemData.name, storyId)) continue;
    const owner = findScopedByName(characters, itemData.ownerName, storyId);
    const location = findScopedByName(locations, itemData.locationName, storyId);
    const newItem: Item = {
      id: generateId(),
      name: itemData.name,
      description: itemData.description,
      status: itemData.status || 'active',
      ownerId: owner?.id,
      locationId: location?.id,
      canonFacts: mergeCanonFacts(undefined, itemData.canonFacts),
      details: itemData.details || '',
      importance: itemData.importance,
      lastUpdatedByChapter: chapterNumber,
      ...scope,
    };
    items.push(newItem);
    logs.push({
      id: generateId(),
      entityType: 'items',
      entityId: newItem.id,
      entityName: newItem.name,
      action: 'created',
      details: `Создан предмет: ${newItem.name}${owner ? ` (владелец: ${owner.name})` : ''}`,
      timestamp: now,
    });
  }

  // 6. Создать сюжетные линии (дубль по имени пропускаем).
  for (const plData of diff.plotLinesToCreate || []) {
    if (findScopedByName(plotLines, plData.name, storyId)) continue;
    const involved = (plData.involvedCharacters || [])
      .map(name => findScopedByName(characters, name, storyId)?.id)
      .filter(Boolean) as string[];

    const newPl: PlotLine = {
      id: generateId(),
      name: plData.name,
      description: plData.description,
      status: plData.status || 'in_progress',
      involvedCharacters: involved,
      canonFacts: mergeCanonFacts(undefined, plData.canonFacts),
      details: plData.details || '',
      importance: plData.importance,
      lastUpdatedByChapter: chapterNumber,
      ...scope,
    };
    plotLines.push(newPl);
    logs.push({
      id: generateId(),
      entityType: 'plotLines',
      entityId: newPl.id,
      entityName: newPl.name,
      action: 'created',
      details: `Новая сюжетная линия: ${newPl.name}`,
      timestamp: now,
    });
  }

  // 7. Обновить сюжетные линии: здесь закрывается арка — статус, глава
  // закрытия и «как именно закрыта» приходят из текста главы.
  if (diff.plotLinesToUpdate) {
    const applied = applyPlotLineUpdates(
      plotLines,
      diff.plotLinesToUpdate,
      chapterNumber,
      now,
      storyId
    );
    plotLines.splice(0, plotLines.length, ...applied.plotLines);
    logs.push(...applied.logs);
  }

  // 8. Обновить предметы: статус, инварианты, передача владельцу и локация.
  if (diff.itemsToUpdate) {
    const applied = applyItemUpdates(items, diff.itemsToUpdate, {
      characters,
      locations,
      chapterNumber,
      now,
      storyId,
    });
    items.splice(0, items.length, ...applied.items);
    characters.splice(0, characters.length, ...applied.characters);
    logs.push(...applied.logs);
  }

  return { entities: { characters, locations, items, plotLines }, logs };
}
