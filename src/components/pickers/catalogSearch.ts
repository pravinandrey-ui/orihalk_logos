/**
 * Поиск и группировка каталога — чистые функции без React.
 *
 * Зачем отдельный модуль: один и тот же матчинг «по смыслу» был продублирован в
 * двух пикерах жанров и расходился (один искал по описанию, другой — ещё и по
 * синонимам). Теперь правило одно, а какие поля искать — решает вызывающий:
 * жанр ищет по имени, описанию, ориентирам и синонимам, автор — по имени,
 * стилю и произведениям.
 */
import type { CatalogGroup, CatalogItemBase } from './types';

/**
 * Совпадает ли запись с запросом. Пустой запрос совпадает со всем; сравнение
 * без регистра и по подстроке — так же, как искали прежние пикеры.
 */
export function matchesCatalogQuery(
  fields: Array<string | null | undefined>,
  query: string
): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return fields.some(field => (field ?? '').toLowerCase().includes(needle));
}

/**
 * Сгруппировать записи по семействам.
 *
 * `order` задаёт порядок известных групп; записи без семейства попадают в
 * `fallbackLabel` («Свои жанры»), и эта группа всегда последняя. Внутри группы
 * порядок исходного списка сохраняется: каталог и оверлей не перемешиваются.
 */
export function groupByFamily<T extends CatalogItemBase>(
  items: readonly T[],
  familyOf: (item: T) => string | null | undefined,
  order: readonly string[],
  fallbackLabel: string
): CatalogGroup<T>[] {
  const byFamily = new Map<string, T[]>();
  for (const item of items) {
    const family = familyOf(item) || fallbackLabel;
    const list = byFamily.get(family) ?? [];
    list.push(item);
    byFamily.set(family, list);
  }

  const rank = (label: string): number => {
    if (label === fallbackLabel) return order.length;
    const index = order.indexOf(label);
    return index < 0 ? order.length - 0.5 : index;
  };

  return Array.from(byFamily.entries())
    .sort((a, b) => rank(a[0]) - rank(b[0]))
    .map(([label, groupItems]) => ({ label, items: groupItems }));
}
