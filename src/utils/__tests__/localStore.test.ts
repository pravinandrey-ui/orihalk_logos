import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  getJSON,
  getString,
  keys,
  readVersioned,
  remove,
  setJSON,
  setString,
  sizeBytes,
  trySetString,
  writeVersioned,
} from '../localStore';
import { asNumber, asRecord } from '../jsonValue';
import { stubWebStorage } from '../../test/helpers/storage';

/** Хранилище, всегда бросающее исключения (приватный режим / переполнение квоты). */
function makeThrowingStorage(): Storage {
  const quota = new Error('The quota has been exceeded.');
  quota.name = 'QuotaExceededError';
  return {
    getItem: () => {
      throw new Error('storage disabled');
    },
    setItem: () => {
      throw quota;
    },
    removeItem: () => {
      throw new Error('storage disabled');
    },
    clear: () => {
      throw new Error('storage disabled');
    },
    key: () => {
      throw new Error('storage disabled');
    },
    get length(): number {
      throw new Error('storage disabled');
    },
  } as unknown as Storage;
}

let local: Storage;
let session: Storage;

beforeEach(() => {
  ({ local, session } = stubWebStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('localStore: safe accessors', () => {
  it('round-trips strings on both drivers', () => {
    expect(setString('a', 'hello')).toBe(true);
    expect(setString('b', 'bye', 'session')).toBe(true);

    expect(getString('a')).toBe('hello');
    expect(getString('b', 'session')).toBe('bye');
    expect(local.getItem('a')).toBe('hello');
    expect(session.getItem('b')).toBe('bye');

    remove('a');
    remove('b', 'session');
    expect(getString('a')).toBeNull();
    expect(getString('b', 'session')).toBeNull();
  });

  it('round-trips JSON', () => {
    setJSON('obj', { x: [1, 2, 3] });
    expect(getJSON('obj')).toEqual({ x: [1, 2, 3] });
  });

  it('returns null for missing or malformed JSON', () => {
    expect(getJSON('missing')).toBeNull();
    local.setItem('broken', '{not json');
    expect(getJSON('broken')).toBeNull();
    // «Светлая строка» не является JSON и не должна ронять чтение.
    local.setItem('plain', 'dark');
    expect(getJSON('plain')).toBeNull();
  });

  it('never throws when storage is unavailable', () => {
    const throwing = makeThrowingStorage();
    vi.stubGlobal('localStorage', throwing);
    vi.stubGlobal('sessionStorage', throwing);

    expect(getString('x')).toBeNull();
    expect(getJSON('x')).toBeNull();
    expect(setString('x', 'v')).toBe(false);
    expect(setJSON('x', { a: 1 })).toBe(false);
    expect(keys()).toEqual([]);
    expect(sizeBytes()).toBe(0);
    expect(() => remove('x')).not.toThrow();

    const result = trySetString('x', 'v');
    expect(result.ok).toBe(false);
    expect((result.error as Error).name).toBe('QuotaExceededError');
  });

  it('lists keys and estimates size', () => {
    local.setItem('ab', 'cd'); // 4 символа -> 8 байт
    local.setItem('e', 'f'); // 2 символа -> 4 байта
    expect(keys().sort()).toEqual(['ab', 'e']);
    expect(sizeBytes()).toBe(12);
    expect(sizeBytes('session')).toBe(0);
  });
});

describe('localStore: versioned read/write', () => {
  it('returns null data for a missing key', () => {
    expect(readVersioned({ key: 'nope', currentVersion: 3 })).toEqual({
      data: null,
      version: 3,
      migrated: false,
    });
  });

  it('reads a nested `{ version, data }` envelope', () => {
    writeVersioned('key', 2, { a: 1 });
    expect(readVersioned<{ a: number }>({ key: 'key', currentVersion: 2 })).toEqual({
      data: { a: 1 },
      version: 2,
      migrated: false,
    });
  });

  it('reads a flat legacy envelope (`{ version, ...fields }`)', () => {
    local.setItem('key', JSON.stringify({ version: 2, a: 1, b: 2 }));
    expect(readVersioned<{ a: number; b: number }>({ key: 'key', currentVersion: 2 })).toEqual({
      data: { a: 1, b: 2 },
      version: 2,
      migrated: false,
    });
  });

  it('treats a payload without `version` as legacy and runs migrations in order', () => {
    local.setItem('key', JSON.stringify({ value: 1 }));
    const steps: number[] = [];
    const result = readVersioned<{ value: number }>({
      key: 'key',
      currentVersion: 3,
      legacyVersion: 0,
      migrations: {
        0: data => {
          steps.push(0);
          return { value: asNumber(asRecord(data)?.value) + 1 };
        },
        1: data => {
          steps.push(1);
          return { value: asNumber(asRecord(data)?.value) * 10 };
        },
      },
    });

    expect(result).toEqual({ data: { value: 20 }, version: 3, migrated: true });
    expect(steps).toEqual([0, 1]);
  });

  it('skips steps that are already applied', () => {
    local.setItem('key', JSON.stringify({ version: 2, data: { value: 5 } }));
    const steps: number[] = [];
    const result = readVersioned<{ value: number }>({
      key: 'key',
      currentVersion: 3,
      migrations: {
        0: data => {
          steps.push(0);
          return data;
        },
        2: data => {
          steps.push(2);
          return { value: asNumber(asRecord(data)?.value) + 1 };
        },
      },
    });

    expect(result.data).toEqual({ value: 6 });
    expect(steps).toEqual([2]);
  });

  it('reads a legacy payload from sessionStorage', () => {
    session.setItem('key', JSON.stringify({ value: 7 }));
    const result = readVersioned<{ value: number }>({
      key: 'key',
      currentVersion: 0,
      driver: 'session',
    });
    expect(result.data).toEqual({ value: 7 });
  });

  it('never throws when the storage JSON is malformed', () => {
    local.setItem('key', '{{{');
    expect(readVersioned({ key: 'key', currentVersion: 1 }).data).toBeNull();
  });
});
