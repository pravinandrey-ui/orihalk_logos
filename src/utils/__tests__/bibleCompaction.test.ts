import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BibleCompactionResultSchema } from '../../agents/schemas';
import { runBibleCompactor } from '../../agents/runner';
import {
  applyCompactionResult,
  collectCompactionTargets,
  compactEntities,
  isCompacted,
  needsCompaction,
} from '../bibleCompaction';
import { LONG_DETAILS_LIMIT } from '../entityFields';
import { silenceConsole } from '../../test/silenceConsole';
import type { Book } from '../../types/book';
import type { Character, EntitiesState, Location } from '../../types/entities';

// Мета-агент сжатия отвечает через LLM — в юнит-тестах он подменяется.
vi.mock('../../agents/runner', () => ({
  runBibleCompactor: vi.fn(),
}));

const mockCompactor = vi.mocked(runBibleCompactor);

// «Сжатие Библии» шумит в stderr в кейсе «одна сущность падает» — это и есть
// предмет проверки, поэтому весь файл глушит ожидаемый warn.
beforeEach(() => {
  silenceConsole();
});

function makeCharacter(partial: Partial<Character> & { id: string; name: string }): Character {
  return {
    description: 'Короткая сводка',
    status: 'active',
    inventory: [],
    ...partial,
  } as Character;
}

function makeLocation(partial: Partial<Location> & { id: string; name: string }): Location {
  return { description: 'Короткая сводка', status: 'active', ...partial } as Location;
}

function makeBook(entities: Partial<EntitiesState> = {}): Book {
  return {
    id: 'b1',
    title: 'Тестовая книга',
    genre: 'Фэнтези',
    synopsis: '',
    updatedAt: 1,
    entities: {
      characters: [],
      locations: [],
      items: [],
      plotLines: [],
      ...entities,
    },
    chapters: [],
  } as unknown as Book;
}

describe('BibleCompactionResultSchema', () => {
  it('parses a valid compaction answer', () => {
    const parsed = BibleCompactionResultSchema.parse({
      description: 'Короткая сводка',
      canonFacts: ['не умеет плавать'],
      details: 'Свёрнутый лор',
    });

    expect(parsed).toEqual({
      description: 'Короткая сводка',
      canonFacts: ['не умеет плавать'],
      details: 'Свёрнутый лор',
    });
  });

  it('falls back to defaults when the model omits fields', () => {
    const parsed = BibleCompactionResultSchema.parse({});

    expect(parsed.description).toBe('');
    expect(parsed.canonFacts).toEqual([]);
    expect(parsed.details).toBe('');
  });

  it('rejects a broken JSON payload instead of guessing', () => {
    expect(() =>
      BibleCompactionResultSchema.parse({ description: 42, canonFacts: 'не массив' })
    ).toThrow();
  });
});

describe('needsCompaction / isCompacted', () => {
  it('marks an entity with long lore or an overgrown summary', () => {
    expect(needsCompaction(makeCharacter({ id: 'c1', name: 'Ария', details: 'Л'.repeat(LONG_DETAILS_LIMIT + 1) }))).toBe(true);
    expect(needsCompaction(makeCharacter({ id: 'c2', name: 'Борис', description: 'О'.repeat(301) }))).toBe(true);
    expect(needsCompaction(makeCharacter({ id: 'c3', name: 'Виктор' }))).toBe(false);
  });

  it('reports the «compacted» state only for a short summary with folded lore', () => {
    expect(isCompacted(makeCharacter({ id: 'c1', name: 'Ария', details: 'Лор', description: 'Сводка' }))).toBe(true);
    expect(isCompacted(makeCharacter({ id: 'c2', name: 'Борис', details: 'Лор', description: 'О'.repeat(301) }))).toBe(false);
    expect(isCompacted(makeCharacter({ id: 'c3', name: 'Виктор' }))).toBe(false);
  });
});

describe('collectCompactionTargets', () => {
  it('collects only the entities that actually need compaction', () => {
    const entities: EntitiesState = {
      characters: [
        makeCharacter({ id: 'c1', name: 'Ария', details: 'Л'.repeat(LONG_DETAILS_LIMIT + 1) }),
        makeCharacter({ id: 'c2', name: 'Борис' }),
      ],
      locations: [makeLocation({ id: 'l1', name: 'Маяк', description: 'О'.repeat(400) })],
      items: [],
      plotLines: [],
    };

    const targets = collectCompactionTargets(entities);

    expect(targets.map(t => `${t.type}:${t.entity.name}`)).toEqual(['character:Ария', 'location:Маяк']);
  });
});

describe('applyCompactionResult', () => {
  it('merges fresh invariants and folds the lore summary', () => {
    const char = makeCharacter({
      id: 'c1',
      name: 'Ария',
      canonFacts: ['не умеет плавать'],
      details: 'Длинный лор',
      description: 'Старая сводка',
    });

    const updated = applyCompactionResult(char, {
      description: 'Новая сводка',
      canonFacts: ['не умеет плавать', 'боится огня'],
      details: 'Свёрнутый лор',
    });

    expect(updated.description).toBe('Новая сводка');
    expect(updated.canonFacts).toEqual(['не умеет плавать', 'боится огня']);
    expect(updated.details).toBe('Свёрнутый лор');
    // Исходная сущность не мутируется.
    expect(char.description).toBe('Старая сводка');
  });

  it('never loses data when the model returns empty fields', () => {
    const char = makeCharacter({ id: 'c1', name: 'Ария', details: 'Длинный лор', description: 'Сводка' });

    const updated = applyCompactionResult(char, { description: '  ', canonFacts: [], details: '' });

    expect(updated.description).toBe('Сводка');
    expect(updated.details).toBe('Длинный лор');
  });
});

describe('compactEntities', () => {
  beforeEach(() => {
    mockCompactor.mockReset();
  });

  const mutators = () => ({
    updateCharacter: vi.fn(),
    updateLocation: vi.fn(),
    updateItem: vi.fn(),
    updatePlotLine: vi.fn(),
  });

  it('applies the compactor answer through the store mutators and reports progress', async () => {
    const book = makeBook({
      characters: [
        makeCharacter({ id: 'c1', name: 'Ария', details: 'Л'.repeat(LONG_DETAILS_LIMIT + 1) }),
      ],
    });
    mockCompactor.mockResolvedValue({
      description: 'Короткая сводка',
      canonFacts: ['правило'],
      details: 'свёрнутый лор',
    });
    const store = mutators();
    const progress: Array<{ done: number; total: number; entityName: string }> = [];

    const summary = await compactEntities(book, store, p => progress.push(p));

    // Сводка несёт ещё `queued` (очередь проб режима отладки) и `stopped`
    // (мягкая остановка): диалог сжатия печатает их отдельными словами.
    // Сверяем подмножеством, иначе счётчики очереди пришлось бы выкинуть.
    expect(summary).toMatchObject({ total: 1, compacted: 1, failed: 0 });
    // Книга обязательна: сжатие берёт из неё per-book промпт агента.
    expect(mockCompactor).toHaveBeenCalledWith(
      book,
      expect.objectContaining({ id: 'c1' }),
      'character'
    );
    expect(store.updateCharacter).toHaveBeenCalledTimes(1);
    const updated = store.updateCharacter.mock.calls[0][0] as Character;
    expect(updated.description).toBe('Короткая сводка');
    expect(updated.details).toBe('свёрнутый лор');
    expect(updated.canonFacts).toEqual(['правило']);
    expect(progress).toEqual([{ done: 1, total: 1, entityName: 'Ария' }]);
  });

  it('keeps going when one entity fails', async () => {
    const book = makeBook({
      characters: [
        makeCharacter({ id: 'c1', name: 'Ария', details: 'Л'.repeat(LONG_DETAILS_LIMIT + 1) }),
      ],
      locations: [makeLocation({ id: 'l1', name: 'Маяк', description: 'О'.repeat(400) })],
    });
    mockCompactor
      .mockRejectedValueOnce(new Error('модель вернула мусор'))
      .mockResolvedValueOnce({ description: 'Ок', canonFacts: [], details: '' });
    const store = mutators();

    const summary = await compactEntities(book, store);

    expect(summary).toMatchObject({ total: 2, compacted: 1, failed: 1 });
    expect(store.updateCharacter).not.toHaveBeenCalled();
    expect(store.updateLocation).toHaveBeenCalledTimes(1);
  });

  it('propagates a user abort instead of swallowing it', async () => {
    const book = makeBook({
      characters: [
        makeCharacter({ id: 'c1', name: 'Ария', details: 'Л'.repeat(LONG_DETAILS_LIMIT + 1) }),
      ],
    });
    mockCompactor.mockRejectedValue(new Error('Запрос прерван пользователем'));

    await expect(compactEntities(book, mutators())).rejects.toThrow('прерван');
  });

  it('does nothing when every description is already short', async () => {
    const summary = await compactEntities(makeBook(), mutators());

    expect(summary).toMatchObject({ total: 0, compacted: 0, failed: 0 });
    expect(mockCompactor).not.toHaveBeenCalled();
  });
});
