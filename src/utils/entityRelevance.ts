import { Book } from '../types/book';
import { EntitiesState, isPlotLineClosedStatus } from '../types/entities';
import { buildNameMatcher, isWordChar, type NameMatcher } from './ahoCorasick';
import { normalizeKey } from './strings';

/**
 * Компактная ссылка на сущность для справочного индекса (имя + статус).
 *
 * `importance` приезжает из Библии не всегда (импорт, ранний черновик), поэтому
 * поле необязательное: отсутствие важности — это не ошибка, а «в конец списка».
 */
export interface CompactEntityRef {
  id: string;
  name: string;
  status: string;
  importance?: 'main' | 'minor';
}

/** Мир «за кадром»: имена и статусы, которых достаточно для решения create/update. */
export interface EntityIndex {
  characters: CompactEntityRef[];
  locations: CompactEntityRef[];
  items: CompactEntityRef[];
  plotLines: CompactEntityRef[];
}

export interface RelevanceSelection {
  /** Сущности «в кадре» главы + их прямые связи (полное описание). */
  relevant: EntitiesState;
  /** Остальной мир — компактный справочный индекс. */
  index: EntityIndex;
}

/**
 * Упоминается ли имя в тексте по границам «слов» (регистронезависимо).
 * Граница — любой символ, кроме буквы или цифры, поэтому «Иван» находится и в
 * «(Иван)», но не в «Ивановский».
 */
export function mentionsName(haystack: string, name: string): boolean {
  const needle = (name || '').trim().toLowerCase();
  if (!haystack || needle.length < 2) return false;
  const text = haystack.toLowerCase();
  let from = 0;
  for (;;) {
    const index = text.indexOf(needle, from);
    if (index < 0) return false;
    const before = index > 0 ? text[index - 1] : '';
    const afterIndex = index + needle.length;
    const after = afterIndex < text.length ? text[afterIndex] : '';
    if ((!before || !isWordChar(before)) && (!after || !isWordChar(after))) return true;
    from = index + 1;
  }
}

/**
 * Кэш матчера по сигнатуре набора сущностей (id + имя + статус), LRU на 4
 * записи. `invalidateContextCache` уже ограничивает частоту вызовов, поэтому
 * дерево перестраивается только при реальной правке Библии.
 */
const MATCHER_CACHE_LIMIT = 4;
const matcherCache = new Map<string, NameMatcher>();

function entitySignature(book: Book): string {
  const { characters, locations, items, plotLines } = book.entities;
  return [characters, locations, items, plotLines]
    .map(list =>
      list.map(entity => `${entity.id}\u001f${entity.name}\u001f${entity.status}`).join('\u001e')
    )
    .join('\u001d');
}

function matcherFor(book: Book): NameMatcher {
  const signature = entitySignature(book);
  const cached = matcherCache.get(signature);
  if (cached) {
    // Переставляем в конец — LRU без отдельного списка.
    matcherCache.delete(signature);
    matcherCache.set(signature, cached);
    return cached;
  }
  const { characters, locations, items, plotLines } = book.entities;
  const matcher = buildNameMatcher(
    [...characters, ...locations, ...items, ...plotLines].map(entity => entity.name)
  );
  matcherCache.set(signature, matcher);
  if (matcherCache.size > MATCHER_CACHE_LIMIT) {
    const oldest = matcherCache.keys().next().value;
    if (oldest !== undefined) matcherCache.delete(oldest);
  }
  return matcher;
}

/** Вес важности для индекса: `main` → `minor` → без важности. */
function importanceRank(entity: { importance?: 'main' | 'minor' }): number {
  if (entity.importance === 'main') return 0;
  if (entity.importance === 'minor') return 1;
  return 2;
}

/**
 * Порядок ссылок индекса: сначала важность, потом порядок Библии.
 *
 * Сортировка устойчивая (`map` + `order`) и не зависит от реализации `sort`:
 * одинаковые важности остаются ровно в том порядке, в каком автор завёл
 * сущности, поэтому промпт детерминирован от прогона к прогону.
 */
function byImportance<T extends { importance?: 'main' | 'minor' }>(entities: T[]): T[] {
  return entities
    .map((entity, order) => ({ entity, order }))
    .sort((a, b) => importanceRank(a.entity) - importanceRank(b.entity) || a.order - b.order)
    .map(entry => entry.entity);
}

/** Карта «имя в нижнем регистре -> id» для сопоставления свободного текста. */
function nameMap(entities: Array<{ id: string; name: string }>): Map<string, string> {
  const map = new Map<string, string>();
  for (const entity of entities) {
    const key = normalizeKey(entity.name);
    if (key && !map.has(key)) map.set(key, entity.id);
  }
  return map;
}

function resolveRef(
  ref: string | undefined,
  byId: Map<string, unknown>,
  byName: Map<string, string>
): string | undefined {
  if (!ref) return undefined;
  if (byId.has(ref)) return ref;
  return byName.get(normalizeKey(ref));
}

/**
 * Выбирает сущности, релевантные текущей главе (Путь A).
 *
 * Правила:
 *  - упоминание имени в фокусе (текст главы + план) — регистронезависимо, по границам слов;
 *  - `importance === 'main'` включается всегда;
 *  - активные сюжетные линии включаются всегда;
 *  - найденные сущности расширяются прямыми связями (предмет → владелец/локация,
 *    персонаж → локация/инвентарь, линия → участники) — транзитивно с ограничением.
 */
export function selectRelevantEntities(
  book: Book,
  focusText: string,
  _chapterNumber?: number,
  options: { pinned?: string[]; excluded?: string[] } = {}
): RelevanceSelection {
  const { characters, locations, items, plotLines } = book.entities;
  const focus = focusText || '';
  // Один проход по тексту вместо regex на каждое имя: дерево строится по всем
  // сущностям сразу и кэшируется по сигнатуре набора.
  const mentioned = matcherFor(book).find(focus);
  const isMentioned = (name: string): boolean => mentioned.has(name.trim().toLowerCase());

  const charById = new Map(characters.map(c => [c.id, c] as const));
  const locById = new Map(locations.map(l => [l.id, l] as const));
  const itemById = new Map(items.map(i => [i.id, i] as const));
  const plotById = new Map(plotLines.map(p => [p.id, p] as const));

  const locByName = nameMap(locations);
  const itemByName = nameMap(items);

  const charIds = new Set<string>();
  const locIds = new Set<string>();
  const itemIds = new Set<string>();
  const plotIds = new Set<string>();

  for (const c of characters) {
    if (c.importance === 'main' || isMentioned(c.name)) charIds.add(c.id);
  }
  for (const l of locations) {
    if (l.importance === 'main' || isMentioned(l.name)) locIds.add(l.id);
  }
  for (const i of items) {
    if (i.importance === 'main' || isMentioned(i.name)) itemIds.add(i.id);
  }
  for (const p of plotLines) {
    const isActive = p.status === 'in_progress' || p.status === 'planned';
    if (p.importance === 'main' || isActive || isMentioned(p.name)) plotIds.add(p.id);
  }

  // Ручные закрепления: сущность в кадре независимо от упоминания.
  for (const id of options.pinned ?? []) {
    if (charById.has(id)) charIds.add(id);
    else if (locById.has(id)) locIds.add(id);
    else if (itemById.has(id)) itemIds.add(id);
    else if (plotById.has(id)) plotIds.add(id);
  }
  const excluded = new Set(options.excluded ?? []);

  // Расширение прямыми связями (транзитивно, с ограничением числа проходов).
  let changed = true;
  let guard = 0;
  while (changed && guard++ < 6) {
    changed = false;

    for (const id of charIds) {
      const c = charById.get(id);
      if (!c) continue;
      const locId = resolveRef(c.location, locById, locByName);
      if (locId && !locIds.has(locId)) {
        locIds.add(locId);
        changed = true;
      }
      for (const inv of c.inventory || []) {
        const itemId = resolveRef(inv, itemById, itemByName);
        if (itemId && !itemIds.has(itemId)) {
          itemIds.add(itemId);
          changed = true;
        }
      }
      for (const rel of c.relationships || []) {
        if (rel.characterId && charById.has(rel.characterId) && !charIds.has(rel.characterId)) {
          charIds.add(rel.characterId);
          changed = true;
        }
      }
    }

    for (const id of itemIds) {
      const it = itemById.get(id);
      if (!it) continue;
      if (it.ownerId && charById.has(it.ownerId) && !charIds.has(it.ownerId)) {
        charIds.add(it.ownerId);
        changed = true;
      }
      if (it.locationId && locById.has(it.locationId) && !locIds.has(it.locationId)) {
        locIds.add(it.locationId);
        changed = true;
      }
    }

    for (const id of locIds) {
      const l = locById.get(id);
      if (!l) continue;
      for (const inhabitant of l.currentInhabitants || []) {
        if (charById.has(inhabitant) && !charIds.has(inhabitant)) {
          charIds.add(inhabitant);
          changed = true;
        }
      }
    }

    for (const id of plotIds) {
      const p = plotById.get(id);
      if (!p) continue;
      for (const member of p.involvedCharacters || []) {
        if (charById.has(member) && !charIds.has(member)) {
          charIds.add(member);
          changed = true;
        }
      }
    }
  }

  for (const id of excluded) {
    charIds.delete(id);
    locIds.delete(id);
    itemIds.delete(id);
    plotIds.delete(id);
  }

  const relevant: EntitiesState = {
    characters: characters.filter(c => charIds.has(c.id)),
    locations: locations.filter(l => locIds.has(l.id)),
    items: items.filter(i => itemIds.has(i.id)),
    plotLines: plotLines.filter(p => plotIds.has(p.id)),
  };

  const toRef = (entity: {
    id: string;
    name: string;
    status: string;
    importance?: 'main' | 'minor';
  }): CompactEntityRef => ({
    id: entity.id,
    name: entity.name,
    status: entity.status,
    ...(entity.importance ? { importance: entity.importance } : {}),
  });

  const index: EntityIndex = {
    characters: byImportance(characters.filter(c => !charIds.has(c.id) && !excluded.has(c.id))).map(toRef),
    locations: byImportance(locations.filter(l => !locIds.has(l.id) && !excluded.has(l.id))).map(toRef),
    items: byImportance(items.filter(i => !itemIds.has(i.id) && !excluded.has(i.id))).map(toRef),
    // Закрытая линия в индекс не попадает вовсе: «не переигрывай развязку»
    // живёт в отдельной секции контекста (последние закрытые линии всей книги),
    // а строка индекса только занимала бы бюджет и не несла запрета.
    plotLines: byImportance(
      plotLines.filter(
        p => !plotIds.has(p.id) && !excluded.has(p.id) && !isPlotLineClosedStatus(p.status)
      )
    ).map(toRef),
  };

  return { relevant, index };
}
