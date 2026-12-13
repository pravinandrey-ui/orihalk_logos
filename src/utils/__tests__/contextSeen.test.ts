import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  contextSeenKey,
  diffContextBadges,
  nextContextSeen,
  readContextSeen,
  writeContextSeen,
  type ContextSeenMap,
} from '../contextSeen';
import { STORAGE_KEYS } from '../storageKeys';
import {
  CONTEXT_SECTION_IDS,
  type ContextSectionId,
  type ContextSectionSnapshot,
} from '../../data/contextSections';
import { stubWebStorage } from '../../test/helpers/storage';

let storage: Storage;

beforeEach(() => {
  storage = stubWebStorage().local;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('отметки «раздел просмотрен»', () => {
  it('ключа нет — ничего не просмотрено', () => {
    expect(readContextSeen()).toEqual({});
  });

  it('ключ записи — пара «книга + глава» и раздел', () => {
    expect(contextSeenKey('book-1', 'ch-2', 'ideas')).toBe('book-1|ch-2|ideas');
  });

  it('запись живёт только для открытой книги', () => {
    writeContextSeen('book-1', {
      'book-1|ch-1|ideas': { count: 3, fingerprint: 'a' },
      'book-2|ch-1|ideas': { count: 1, fingerprint: 'b' },
    });

    // Счётчик — подсказка текущей работы, а не журнал по всем книгам.
    expect(readContextSeen()).toEqual({ 'book-1|ch-1|ideas': { count: 3, fingerprint: 'a' } });
  });

  it('битая запись и чужие значения читаются как пустая карта', () => {
    storage.setItem(STORAGE_KEYS.contextSeen, 'не json');
    expect(readContextSeen()).toEqual({});

    storage.setItem(STORAGE_KEYS.contextSeen, '[1, 2]');
    expect(readContextSeen()).toEqual({});

    storage.setItem(
      STORAGE_KEYS.contextSeen,
      JSON.stringify({ broken: { count: 'три' }, ok: { count: 2, fingerprint: 'x' } })
    );
    expect(readContextSeen()).toEqual({ ok: { count: 2, fingerprint: 'x' } });
  });

  it('не падает при недоступном хранилище', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(readContextSeen()).toEqual({});
    expect(() => writeContextSeen('book-1', {})).not.toThrow();
  });
});

/** Снимок всех разделов: значения по умолчанию — «пусто». */
function snapshots(
  overrides: Partial<Record<ContextSectionId, ContextSectionSnapshot>> = {}
): Record<ContextSectionId, ContextSectionSnapshot> {
  const base = {} as Record<ContextSectionId, ContextSectionSnapshot>;
  for (const id of CONTEXT_SECTION_IDS) base[id] = { count: 0, fingerprint: '' };
  return { ...base, ...overrides };
}

describe('счётчики разделов', () => {
  it('первый показ — базовый замер, а не «изменение»', () => {
    const next = nextContextSeen({}, snapshots(), 'book-1', 'ch-1', null);

    expect(next).not.toBeNull();
    // Записаны все разделы: следующий показ уже сравним.
    expect(Object.keys(next as ContextSeenMap)).toHaveLength(CONTEXT_SECTION_IDS.length);
    // И ни одного счётчика: сравнивать не с чем.
    expect(diffContextBadges(next as ContextSeenMap, snapshots(), 'book-1', 'ch-1')).toEqual({});
  });

  it('прирост единиц показывается числом', () => {
    const seen: ContextSeenMap = { 'book-1|ch-1|ideas': { count: 1, fingerprint: 'a' } };
    const current = snapshots({ ideas: { count: 4, fingerprint: 'a' } });

    expect(diffContextBadges(seen, current, 'book-1', 'ch-1')).toEqual({ ideas: 3 });
  });

  it('правка без прироста даёт «1»', () => {
    const seen: ContextSeenMap = { 'book-1|ch-1|plan': { count: 2, fingerprint: 'старый' } };
    const current = snapshots({ plan: { count: 2, fingerprint: 'новый' } });

    expect(diffContextBadges(seen, current, 'book-1', 'ch-1')).toEqual({ plan: 1 });
  });

  it('открытие раздела снимает его счётчик', () => {
    const seen: ContextSeenMap = { 'book-1|ch-1|ideas': { count: 1, fingerprint: 'a' } };
    const current = snapshots({ ideas: { count: 4, fingerprint: 'a' } });

    const next = nextContextSeen(seen, current, 'book-1', 'ch-1', 'ideas');
    expect(next).not.toBeNull();
    expect(diffContextBadges(next as ContextSeenMap, current, 'book-1', 'ch-1')).toEqual({});
  });

  it('первое открытие раздела не бросает: записи ещё нет', () => {
    // Именно здесь падало чтение `previous.count` до проверки на отсутствие записи.
    expect(() => nextContextSeen({}, snapshots(), 'book-1', 'ch-1', 'brief')).not.toThrow();
  });

  it('менять нечего — возвращается null', () => {
    const current = snapshots({ ideas: { count: 2, fingerprint: 'a' } });
    const seen: ContextSeenMap = {
      'book-1|ch-1|ideas': { count: 2, fingerprint: 'a' },
    };
    // Остальные разделы закрыты: их снимки в карте уже есть.
    for (const id of CONTEXT_SECTION_IDS) {
      if (id === 'ideas') continue;
      seen[contextSeenKey('book-1', 'ch-1', id)] = { count: 0, fingerprint: '' };
    }

    expect(nextContextSeen(seen, current, 'book-1', 'ch-1', null)).toBeNull();
    expect(nextContextSeen(seen, current, 'book-1', 'ch-1', 'ideas')).toBeNull();
  });
});
