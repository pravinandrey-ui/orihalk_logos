import { describe, expect, it } from 'vitest';
import { EXPECTATION_MAX, TONE_MAX } from '../fieldLimits';
import { AUDIENCE_AGE_OPTIONS, AUDIENCE_AGES } from '../audienceOptions';
import { TARGET_AUDIENCE_AGE_LABELS } from '../../types/book';
import { normalizeImportedMeta } from '../../utils/bookImport/parse';

/**
 * Пределы длины и подписи возраста.
 *
 * Оба реестра появились потому, что одно и то же поле жило с двумя разными
 * пределами, а возрастная категория — с одной длинной подписью в сегменте.
 */
describe('fieldLimits', () => {
  it('тон — 200, ожидания — 400: как в промптах и импорте', () => {
    expect(TONE_MAX).toBe(200);
    expect(EXPECTATION_MAX).toBe(400);
  });

  it('импорт книги режет ожидания по EXPECTATION_MAX, а не по своему числу', () => {
    const tooLong = 'я'.repeat(EXPECTATION_MAX + 50);
    const meta = normalizeImportedMeta(
      { title: 'Тихий порт', readerExpectation: tooLong },
      { title: 'Тихий порт', genre: 'Мистика', synopsis: 'Море молчало.' }
    );
    expect(meta.targetAudience?.readerExpectation?.length).toBe(EXPECTATION_MAX);
  });

  it('короткое значение не теряется', () => {
    const meta = normalizeImportedMeta(
      { readerExpectation: 'Динамичный сюжет и светлый финал' },
      { title: 'Тихий порт', genre: 'Мистика', synopsis: 'Море молчало.' }
    );
    expect(meta.targetAudience?.readerExpectation).toBe('Динамичный сюжет и светлый финал');
  });
});

describe('audienceOptions', () => {
  it('у каждой категории есть короткая подпись', () => {
    for (const option of AUDIENCE_AGE_OPTIONS) {
      expect(option.shortLabel.length, `категория ${option.value}`).toBeGreaterThan(0);
    }
  });

  it('полная подпись — из домена: она уходит в промпт и не меняется реестром UI', () => {
    for (const option of AUDIENCE_AGE_OPTIONS) {
      expect(option.label).toBe(TARGET_AUDIENCE_AGE_LABELS[option.value]);
    }
    expect(AUDIENCE_AGES).toEqual(['children', 'ya', 'adult', 'na']);
  });
});
