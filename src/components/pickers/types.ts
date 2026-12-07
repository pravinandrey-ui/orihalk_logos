/**
 * Общий формат каталога: типы оболочки, а не её логика.
 *
 * Правило проекта: оболочка умеет **только раскладку** (поиск → полки →
 * список → панель описания → подвал). Строки, панель и семантика остаются в
 * своих пикерах: жанры, авторы, сущности Библии и чаты не делят один условный
 * «универсальный» компонент — иначе получится god-component и разъедутся
 * `data-testid`.
 */

/** Минимум, который оболочка знает о записи: id, имя и одна строка под ним. */
export interface CatalogItemBase {
  id: string;
  label: string;
  /** Короткая строка под именем: жанр, сводка, произведение. */
  hint?: string;
}

/** Полка (вкладка) каталога: «Популярные», «Все по семействам», «Пресеты». */
export interface CatalogShelf<T extends CatalogItemBase = CatalogItemBase> {
  id: string;
  label: string;
  items: readonly T[];
  /**
   * Свой `data-testid` вкладки. Нужен там, где прежние сценарии адресуют вкладку
   * по своему имени (`genre-dialog-tab-popular`): testid-ы — часть контракта.
   */
  testId?: string;
}

/** Что оболочка передаёт строке: фокус и способ его поставить. */
export interface CatalogRowState {
  focused: boolean;
  onFocus: () => void;
}

/** Поля, по которым ищет поиск: имя, описание, ориентиры, синонимы. */
export type CatalogSearchFields<T> = (item: T) => Array<string | null | undefined>;

/** Группа списка (семейство жанров, основной жанр автора). */
export interface CatalogGroup<T extends CatalogItemBase> {
  label: string;
  items: T[];
}
