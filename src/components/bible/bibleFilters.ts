import type { EntityCrudFilter } from './EntityCrudTab';
import type { Character, Item, Location, PlotLine } from '../../types/entities';

/**
 * Быстрые фильтры по статусу для вкладок Библии.
 *
 * Одна форма на все четыре вкладки: «Все статусы» по умолчанию и перечисление
 * значений статуса. Живёт отдельным модулем, чтобы конфиги карточек оставались
 * описанием своей сущности, а не ещё одним списком опций.
 */

/** Фильтр «все статусы + перечисление» для сущности со `status`. */
function statusFilter<T extends { status: string }>(
  options: Array<{ value: string; label: string }>
): EntityCrudFilter<T> {
  return {
    defaultValue: 'all',
    allLabel: 'Все статусы',
    placeholder: 'Статус',
    options,
    matches: (entity, value) => value === 'all' || entity.status === value,
  };
}

export const charactersFilter = statusFilter<Character>([
  { value: 'active', label: 'Активные' },
  { value: 'deceased', label: 'Погибшие' },
  { value: 'lost', label: 'Пропавшие' },
]);

export const locationsFilter = statusFilter<Location>([
  { value: 'active', label: 'Доступные' },
  { value: 'destroyed', label: 'Разрушенные' },
  { value: 'unknown', label: 'Не исследованы' },
]);

export const itemsFilter = statusFilter<Item>([
  { value: 'active', label: 'Существуют' },
  { value: 'lost', label: 'Утеряны' },
  { value: 'destroyed', label: 'Уничтожены' },
]);

export const plotLinesFilter = statusFilter<PlotLine>([
  { value: 'planned', label: 'Запланированы' },
  { value: 'in_progress', label: 'В развитии' },
  { value: 'resolved', label: 'Разрешены' },
  { value: 'abandoned', label: 'Крючки' },
]);
