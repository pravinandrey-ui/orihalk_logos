/**
 * Story Contract: структурированная модель истории.
 *
 * План перестаёт быть «текстом абзацем»: у единицы (глава, рассказ) есть тип
 * сцены, уникальное действие, сдвиг расстановки сил и ссылки на канон и линии.
 * Это контракт, который проверяют валидаторы до генерации прозы.
 */

/** Тип сцены/бита — инструмент разнообразия, а не украшение. */
export type Beat =
  | 'discovery'
  | 'confrontation'
  | 'negotiation'
  | 'trial'
  | 'escape'
  | 'chase'
  | 'betrayal'
  | 'intimate'
  | 'public'
  | 'failure'
  | 'recovery'
  | 'preparation'
  | 'consequence'
  | 'sacrifice'
  | 'ritual'
  | 'investigation';

export const BEATS: Beat[] = [
  'discovery',
  'confrontation',
  'negotiation',
  'trial',
  'escape',
  'chase',
  'betrayal',
  'intimate',
  'public',
  'failure',
  'recovery',
  'preparation',
  'consequence',
  'sacrifice',
  'ritual',
  'investigation',
];

/** Ссылка на сущность канона: персонаж, локация, предмет или документ. */
export interface EntityRef {
  kind: 'character' | 'location' | 'item' | 'document' | 'institution';
  name: string;
}

/** Ссылка на сюжетную линию. */
export interface PlotLineRef {
  name: string;
}

/** Ссылка на документ: кто выдал, кому и что меняет. */
export interface DocumentRef {
  name: string;
  issuer?: string;
  addressee?: string;
  consequence: string;
}

/**
 * Контракт единицы истории: то, что должно быть известно до генерации прозы.
 * Поля опциональны: у старых книг контракта нет, и это не должно ломать чтение.
 */
export interface StoryContract {
  pov?: string;
  time?: string;
  placeId?: string;
  goal: string;
  obstacle: string;
  turn: string;
  decision: string;
  cost: string;
  outcome: string;
  beat?: Beat;
  /** Чего ещё не было в этой единице. */
  uniqueAction?: string;
  /** Что меняется: власть, доверие или знание. */
  powerShift?: 'power' | 'trust' | 'knowledge';
  documents?: DocumentRef[];
  introduces?: EntityRef[];
  advances?: PlotLineRef[];
  resolves?: PlotLineRef[];
  forbidden?: string[];
}
