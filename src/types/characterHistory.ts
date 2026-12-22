/**
 * История изменений персонажей: что и когда поменялось в ключевых полях.
 *
 * Хранится в документе книги (`Book.characterHistory`), а не отдельным ключом
 * устройства: история едет с бэкапом и синхронизацией и живёт столько же,
 * сколько сама книга. Записи ограничены по количеству, чтобы не раздувать книгу.
 */
export type CharacterHistoryField =
  | 'appearance'
  | 'age'
  | 'personality'
  | 'location'
  | 'status'
  | 'position';

export interface CharacterHistoryChange {
  field: CharacterHistoryField;
  before: string;
  after: string;
}

export interface CharacterHistoryEntry {
  id: string;
  characterId: string;
  characterName: string;
  chapterId?: string;
  chapterNumber?: number;
  timestamp: number;
  source: 'manual' | 'world' | 'import' | 'rollback';
  changes: CharacterHistoryChange[];
  note?: string;
}

/** Потолок журнала на книгу: старые записи вытесняются, новые остаются. */
export const CHARACTER_HISTORY_LIMIT = 500;

export const CHARACTER_HISTORY_FIELDS: readonly CharacterHistoryField[] = [
  'appearance',
  'age',
  'personality',
  'location',
  'status',
  'position',
];

export const CHARACTER_HISTORY_FIELD_LABELS: Record<CharacterHistoryField, string> = {
  appearance: 'Внешность',
  age: 'Возраст',
  personality: 'Характер',
  location: 'Локация',
  status: 'Статус',
  position: 'Положение',
};
