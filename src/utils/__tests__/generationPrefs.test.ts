import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import {
  DEFAULT_IDEAS_COUNT,
  IDEAS_COUNT_MAX,
  IDEAS_COUNT_MIN,
  getGenerationPrefs,
  normalizeIdeasCount,
  setIdeasCount,
  subscribeGenerationPrefs,
} from '../generationPrefs';
import { STORAGE_KEYS } from '../storageKeys';
import { stubWebStorage } from '../../test/helpers/storage';

/**
 * Число идей продолжения — настройка, которая уезжает в бэкап, поэтому она живёт
 * отдельным ключом `generationPrefs`, а не в `editorPrefs`. Тест держит границы
 * (3–9) и живое обновление без перезагрузки.
 */

let local: Storage;

beforeEach(() => {
  local = stubWebStorage().local;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('generationPrefs', () => {
  it('по умолчанию три идеи', () => {
    expect(getGenerationPrefs().ideasCount).toBe(DEFAULT_IDEAS_COUNT);
  });

  it('границы 3–9 соблюдаются, мусор даёт дефолт', () => {
    expect(normalizeIdeasCount(0)).toBe(IDEAS_COUNT_MIN);
    expect(normalizeIdeasCount(20)).toBe(IDEAS_COUNT_MAX);
    expect(normalizeIdeasCount(5.4)).toBe(5);
    expect(normalizeIdeasCount('7')).toBe(DEFAULT_IDEAS_COUNT);
    expect(normalizeIdeasCount(Number.NaN)).toBe(DEFAULT_IDEAS_COUNT);
  });

  it('запись читается обратно и будит подписчиков', () => {
    const seen: number[] = [];
    const unsubscribe = subscribeGenerationPrefs(prefs => seen.push(prefs.ideasCount));

    setIdeasCount(6);
    unsubscribe();

    expect(getGenerationPrefs().ideasCount).toBe(6);
    expect(seen).toEqual([6]);
    expect(local.getItem(STORAGE_KEYS.generationPrefs)).toContain('6');
  });

  it('битая запись в хранилище не ломает настройку', () => {
    local.setItem(STORAGE_KEYS.generationPrefs, '{не json');
    expect(getGenerationPrefs().ideasCount).toBe(DEFAULT_IDEAS_COUNT);
  });
});
