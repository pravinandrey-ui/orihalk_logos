import type { PlotLineObligations, PlotLineScope } from './plotLine';

export type EntityStatus = 'active' | 'deceased' | 'lost' | 'destroyed' | 'completed' | 'unknown';

/**
 * Допустимые статусы по видам сущностей — единый источник значений для типов
 * домена и Zod-схем агентов (`agents/schemas.ts`). Наборы разные: персонаж не
 * может быть `destroyed`, локация — `deceased` и т. д.
 */
export const CHARACTER_STATUSES = ['active', 'deceased', 'lost'] as const;
export const LOCATION_STATUSES = ['active', 'destroyed', 'unknown'] as const;
/** Обновления локации у́же создания: Хранитель мира не переводит её в `unknown`. */
export const LOCATION_UPDATE_STATUSES = ['active', 'destroyed'] as const;
export const ITEM_STATUSES = ['active', 'lost', 'destroyed'] as const;
export const PLOT_LINE_STATUSES = ['planned', 'in_progress', 'resolved', 'abandoned'] as const;

/** Статус сюжетной линии. */
type PlotLineStatus = (typeof PLOT_LINE_STATUSES)[number];

/**
 * Закрытые статусы линии: `resolved` — развязка случилась в тексте,
 * `abandoned` — линия осознанно оставлена крючком на продолжение.
 *
 * Единственный источник для аудита финала и применения диффа: если наборы
 * разойдутся, полнота финала и «перезакрытие» линии начнут считать по-разному.
 */
const CLOSED_PLOT_LINE_STATUSES = ['resolved', 'abandoned'] as const;

/** Линия закрыта (развязка в тексте или осознанный крючок). */
export function isPlotLineClosedStatus(status: string | undefined): boolean {
  return (CLOSED_PLOT_LINE_STATUSES as readonly string[]).includes(status ?? '');
}

/** Важность сущности для выборки релевантного контекста (Путь A). */
export type EntityImportance = 'main' | 'minor';

/**
 * Общий набор полей «канон + лор» для всех сущностей Библии (§2).
 *
 * - `description` — короткая каноничная сводка (≤ ~300 симв.);
 * - `canonFacts` — проверяемые инварианты (способности, ограничения, правила);
 * - `details` — полный лор/история, который может сжиматься ИИ (Путь B);
 * - `importance` — важность для выборки релевантных сущностей.
 */
export interface EntityCanonFields {
  /** Портрет/вид сущности: id вложения в `assets` (`kind: 'illustration'`). */
  imageAssetId?: string;
  /** Проверяемые инварианты: способности, ограничения, правила (≤ ~120 симв. на факт). */
  canonFacts?: string[];
  /** Полный лор/история сущности (длинный текст, может сжиматься ИИ). */
  details?: string;
  /** `main` — сущность всегда попадает в контекст аналитических агентов. */
  importance?: EntityImportance;
}

export interface Character extends EntityCanonFields {
  id: string;
  name: string;
  description: string;
  status: EntityStatus;
  /** id рассказа сборника (нет — общий канон сборника или книга без рассказов). */
  storyId?: string;
  /**
   * Канон имени и бытовых фактов. Модель не должна выводить отчество, возраст
   * или класс из головы: эти поля — единственный источник для `canonGate`.
   */
  fullName?: string;
  patronymic?: string;
  addressForms?: string[];
  age?: number;
  /** Внешность персонажа: необязательное описываемое поле. */
  appearance?: string;
  /** Характер и манера держаться: необязательное описываемое поле. */
  personality?: string;
  /** Положение в мире: роль, должность, социальный статус. */
  position?: string;
  grade?: string;
  school?: string;
  class?: string;
  /** Где персонаж находится сейчас (по последней написанной главе). */
  location?: string;
  /** Первое появление в тексте: глава, сцена или короткая пометка. */
  firstAppearance?: string;
  inventory?: string[];          // IDs предметов или названия
  relationships?: {              // Связи с другими персонажами
    characterId: string;
    relationshipType: string;
  }[];
  goals?: string;
  fears?: string;
  /**
   * Манера речи: ритм, лексикон, обращения, любимые обороты.
   *
   * Идёт в промпт отдельным блоком голосов (`buildCharacterVoicesBlock`), чтобы
   * герои не говорили одинаковыми короткими фразами.
   */
  voice?: string;
  /**
   * Проверяемые знания персонажа: факты, которые он знает к текущему состоянию
   * канона. Не «что он чувствует», а «что ему известно».
   */
  knowledge?: string[];
  /** Номер главы, которая создала/обновила эту запись (провенанс Библии). */
  lastUpdatedByChapter?: number;
}

export interface Location extends EntityCanonFields {
  id: string;
  name: string;
  description: string;
  status: EntityStatus;
  /** id рассказа сборника (нет — общий канон сборника или книга без рассказов). */
  storyId?: string;
  currentInhabitants?: string[]; // IDs персонажей
  /** Номер главы, которая создала/обновила эту запись (провенанс Библии). */
  lastUpdatedByChapter?: number;
}

export interface Item extends EntityCanonFields {
  id: string;
  name: string;
  description: string;
  status: EntityStatus;
  /** id рассказа сборника (нет — общий канон сборника или книга без рассказов). */
  storyId?: string;
  ownerId?: string;              // ID персонажа-владельца
  locationId?: string;           // ID локации, где находится
  /** Номер главы, которая создала/обновила эту запись (провенанс Библии). */
  lastUpdatedByChapter?: number;
}

export interface PlotLine extends EntityCanonFields, PlotLineObligations {
  id: string;
  name: string;
  description: string;
  status: PlotLineStatus;
  /**
   * Масштаб линии: `book` — закрывается в этой книге, `series` — сквозная арка
   * серии и закрывается финализатором серии, а не тома.
   */
  scope?: PlotLineScope;
  /**
   * Стабильный id сквозной арки: одинаков у одной линии во всех томах.
   * Имя — отображаемое, а не ключ: переименование не должно рвать серию.
   */
  seriesArcId?: string;
  /** Псевдонимы имени: «Илья Громов», «Илья Викторович», «Громов-младший». */
  aliases?: string[];
  /** id рассказа сборника (нет — общий канон сборника или книга без рассказов). */
  storyId?: string;
  involvedCharacters?: string[]; // IDs связанных персонажей
  /** IDs связанных локаций: где линия развивается (аддитивное поле). */
  involvedLocations?: string[];
  /**
   * Глава, в которой линия закрыта по тексту (факт, а не план).
   *
   * План («закроем в главе N») живёт в `finaleConfig.lastPlan` — в Библию он не
   * пишется: иначе план и факт смешиваются, и аудит не может отличить
   * запланированное закрытие от состоявшегося.
   */
  resolutionChapter?: number;
  /**
   * «Как именно закрыта» — 1–2 предложения (≤300 симв.) из текста главы.
   * Пустое значение легально: у книг, закрытых до появления поля, «закрыта, но
   * неизвестно как» — это `info` в аудите, а не дефект.
   */
  resolutionSummary?: string;
  /** Номер главы, которая создала/обновила эту запись (провенанс Библии). */
  lastUpdatedByChapter?: number;
}

export interface EntitiesState {
  characters: Character[];
  locations: Location[];
  items: Item[];
  plotLines: PlotLine[];
}
