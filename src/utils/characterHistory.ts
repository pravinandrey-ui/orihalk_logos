/**
 * Чистые правила истории персонажей: снимок отслеживаемых полей, сравнение и
 * добавление записей в книгу. Используется и ручными действиями стора, и
 * применением диффа «Мира», и импортом — чтобы история была одной природы.
 */
import type { Book } from '../types/book';
import type { Character } from '../types/entities';
import {
  CHARACTER_HISTORY_FIELDS,
  CHARACTER_HISTORY_FIELD_LABELS,
  CHARACTER_HISTORY_LIMIT,
  type CharacterHistoryChange,
  type CharacterHistoryEntry,
  type CharacterHistoryField,
} from '../types/characterHistory';
import { generateId } from './ids';

const STATUS_LABELS: Record<string, string> = {
  active: 'Активен',
  deceased: 'Погиб',
  lost: 'Пропал',
  destroyed: 'Уничтожен',
  completed: 'Завершён',
  unknown: 'Неизвестно',
};

export function characterTrackedValues(
  character: Pick<Character, 'appearance' | 'age' | 'personality' | 'location' | 'status' | 'position'>
): Record<CharacterHistoryField, string> {
  return {
    appearance: (character.appearance ?? '').trim(),
    age: typeof character.age === 'number' && Number.isFinite(character.age) && character.age > 0
      ? String(Math.round(character.age))
      : '',
    personality: (character.personality ?? '').trim(),
    location: (character.location ?? '').trim(),
    status: character.status ?? '',
    position: (character.position ?? '').trim(),
  };
}

export function characterHistoryChanges(
  before: Character | null | undefined,
  after: Character
): CharacterHistoryChange[] {
  if (!before) return [];
  const prev = characterTrackedValues(before);
  const next = characterTrackedValues(after);
  const changes: CharacterHistoryChange[] = [];
  for (const field of CHARACTER_HISTORY_FIELDS) {
    if (prev[field] !== next[field]) {
      changes.push({ field, before: prev[field], after: next[field] });
    }
  }
  return changes;
}

export function formatCharacterHistoryValue(field: CharacterHistoryField, value: string): string {
  if (!value.trim()) return '—';
  if (field === 'status') return STATUS_LABELS[value] ?? value;
  return value;
}

export function characterHistoryFieldLabel(field: CharacterHistoryField): string {
  return CHARACTER_HISTORY_FIELD_LABELS[field];
}

export function appendCharacterHistory(book: Book, entries: CharacterHistoryEntry[]): Book {
  if (entries.length === 0) return book;
  const history = [...(book.characterHistory ?? []), ...entries].slice(
    -CHARACTER_HISTORY_LIMIT
  );
  return { ...book, characterHistory: history };
}

export interface CharacterHistoryMeta {
  source: CharacterHistoryEntry['source'];
  chapterId?: string;
  chapterNumber?: number;
  timestamp?: number;
  note?: string;
}

/** Собрать записи по разнице двух снимков Библии (существующие персонажи). */
export function buildCharacterHistoryEntries(
  beforeCharacters: readonly Character[],
  afterCharacters: readonly Character[],
  meta: CharacterHistoryMeta
): CharacterHistoryEntry[] {
  const byId = new Map(beforeCharacters.map(character => [character.id, character]));
  const timestamp = meta.timestamp ?? Date.now();
  const entries: CharacterHistoryEntry[] = [];
  for (const after of afterCharacters) {
    const before = byId.get(after.id);
    const changes = characterHistoryChanges(before, after);
    if (changes.length === 0) continue;
    entries.push({
      id: generateId(),
      characterId: after.id,
      characterName: after.name,
      ...(meta.chapterId ? { chapterId: meta.chapterId } : {}),
      ...(meta.chapterNumber !== undefined ? { chapterNumber: meta.chapterNumber } : {}),
      timestamp,
      source: meta.source,
      changes,
      ...(meta.note ? { note: meta.note } : {}),
    });
  }
  return entries;
}
