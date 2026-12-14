import { describe, expect, it } from 'vitest';
import type { Chapter } from '../../types/chapter';
import { importedChapterCount, IMPORT_TIME_TOLERANCE_MS } from '../bookImport/backfill';

function chapter(number: number, contentUpdatedAt?: number): Chapter {
  return {
    id: `ch-${number}`,
    number,
    title: `Глава ${number}`,
    plan: '',
    content: 'Текст.',
    ...(contentUpdatedAt ? { contentUpdatedAt } : {}),
  } as Chapter;
}

describe('importedChapterCount', () => {
  it('считает только главы, записанные не позже импорта', () => {
    const importedAt = 1_000_000;
    const chapters = [
      chapter(1, importedAt - 10_000),
      chapter(2, importedAt + IMPORT_TIME_TOLERANCE_MS),
      chapter(3, importedAt + 60_000),
    ];
    expect(importedChapterCount(chapters, importedAt)).toBe(2);
  });

  it('без времени импорта считает все текущие главы', () => {
    expect(importedChapterCount([chapter(1), chapter(2)])).toBe(2);
  });

  it('не оставляет нулевую границу, если время не совпало', () => {
    const importedAt = 1_000_000;
    expect(importedChapterCount([chapter(1, importedAt + 999_999)], importedAt)).toBe(1);
  });
});
