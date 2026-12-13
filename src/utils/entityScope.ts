/**
 * Область сущностей Библии: книга целиком или рассказ сборника + общий канон.
 *
 * В сборнике у рассказа свои персонажи и места, поэтому «Иван» из рассказа 1 не
 * должен сливаться с «Иваном» из рассказа 3. Совпадение по имени ищется **только
 * внутри рассказа главы или в общем каноне** (сущности без `storyId`).
 *
 * Для книг и рассказов (`storyId` не передан) правила прежние: имя совпадает по
 * всей Библии. Утилиты чистые, чтобы правила покрывались тестами без стора.
 */

/** Индекс сущности по id, затем по имени внутри области рассказа. */
export function findScopedEntityIndex<T extends { id: string; name: string; storyId?: string }>(
  list: T[],
  update: { id?: string; name: string },
  storyId?: string
): number {
  if (update.id) {
    const byId = list.findIndex(entity => entity.id === update.id);
    if (byId >= 0) return byId;
  }
  const key = update.name.trim().toLowerCase();
  if (!key) return -1;
  if (!storyId) {
    return list.findIndex(entity => entity.name.trim().toLowerCase() === key);
  }
  // Сначала свой рассказ, потом общий канон: одинаковые имена в разных рассказах
  // остаются разными сущностями.
  const sameStory = list.findIndex(
    entity => entity.storyId === storyId && entity.name.trim().toLowerCase() === key
  );
  if (sameStory >= 0) return sameStory;
  return list.findIndex(
    entity => !entity.storyId && entity.name.trim().toLowerCase() === key
  );
}

/** Сущность по имени в области рассказа (та же приоритетность, что выше). */
export function findScopedByName<T extends { name: string; storyId?: string }>(
  list: T[],
  name: string | undefined,
  storyId?: string
): T | undefined {
  const key = (name || '').trim().toLowerCase();
  if (!key) return undefined;
  if (!storyId) return list.find(entity => entity.name.trim().toLowerCase() === key);
  return (
    list.find(entity => entity.storyId === storyId && entity.name.trim().toLowerCase() === key) ??
    list.find(entity => !entity.storyId && entity.name.trim().toLowerCase() === key)
  );
}
