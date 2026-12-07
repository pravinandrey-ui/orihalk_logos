import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  applyGenresBatch,
  applyPresetsBatch,
  extractBatchArray,
  genreDetailFromEntry,
  parseGenresBatch,
  parsePresetsBatch,
  resolveImportChannel,
} from '../libraryImport';
import { useLibraryStore } from '../../stores/useLibraryStore';
import { EMPTY_OVERLAY } from '../catalogOverlay';
import { stubWebStorage } from '../../test/helpers/storage';

beforeEach(() => {
  stubWebStorage();
  useLibraryStore.setState({ overlay: { ...EMPTY_OVERLAY, genreDetails: {} } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Валидные операторы стиля — минимальный профиль, который проходит схему импорта. */
const style = {
  syntax: 'Короткие рубленые фразы',
  lexicon: 'Сухая предметная лексика',
  metaphor: 'Редкая, приземлённая',
  tempo: 'средний' as const,
  pov: 'Третье лицо',
  tonality: 'Холодная ирония',
  antiPatterns: ['пафос'],
};

describe('extractBatchArray', () => {
  it('принимает сам массив, обёртку по known-ключу и одиночный объект', () => {
    expect(extractBatchArray([{ a: 1 }])).toEqual([{ a: 1 }]);
    expect(extractBatchArray({ authors: [{ a: 1 }] })).toEqual([{ a: 1 }]);
    expect(extractBatchArray({ presets: [{ b: 2 }] })).toEqual([{ b: 2 }]);
    expect(extractBatchArray({ name: 'Одиночная запись' })).toEqual([{ name: 'Одиночная запись' }]);
  });

  it('на не-объектах отдаёт пустой массив', () => {
    expect(extractBatchArray('текст')).toEqual([]);
    expect(extractBatchArray(null)).toEqual([]);
  });
});

describe('parseGenresBatch', () => {
  it('берёт description как есть, а landmarks чистит от пустых', () => {
    const raw = JSON.stringify([
      {
        name: 'Нуар',
        description: 'Мрачный криминальный сюжет',
        landmarks: ['Хэммет', '', '  ', 'Чандлер'],
        family: 'Криминал',
      },
      { name: '' },
    ]);

    const { items, rejected } = parseGenresBatch(raw);

    expect(items).toHaveLength(1);
    expect(items[0].landmarks).toEqual(['Хэммет', 'Чандлер']);
    expect(items[0].family).toBe('Криминал');
    expect(rejected).toHaveLength(1);
  });

  it('принимает запись без family (поле опционально)', () => {
    const { items } = parseGenresBatch(JSON.stringify([{ name: 'Нуар', description: 'Текст' }]));

    expect(items[0].family).toBeUndefined();
  });
});

describe('parsePresetsBatch', () => {
  it('разбирает пачку пресетов из обёртки { presets: [...] }', () => {
    const raw = JSON.stringify({ presets: [{ name: 'Сухой нуар', genre: 'Нуар', style }] });

    const { items, rejected } = parsePresetsBatch(raw);

    expect(rejected).toHaveLength(0);
    expect(items[0].name).toBe('Сухой нуар');
    expect(items[0].genre).toBe('Нуар');
  });
});

describe('genreDetailFromEntry', () => {
  it('отбрасывает пустые поля и обрезает значения', () => {
    expect(genreDetailFromEntry({ name: 'X', description: '   ', landmarks: [], family: '' })).toEqual(
      {}
    );
    expect(
      genreDetailFromEntry({
        name: 'X',
        description: '  Описание  ',
        landmarks: ['Ориентир'],
        family: ' Семейство ',
      })
    ).toEqual({ description: 'Описание', landmarks: ['Ориентир'], family: 'Семейство' });
  });
});

describe('apply* — единственная точка записи в оверлей', () => {
  it('applyGenresBatch создаёт свои жанры и обогащает известные', () => {
    const result = applyGenresBatch(
      [
        { name: 'Нуар', description: 'Новое описание', landmarks: ['Новый ориентир'] },
        { name: 'Постмодерн', description: 'Гибрид вымысла и правды', landmarks: [] },
      ],
      ['Нуар']
    );

    const overlay = useLibraryStore.getState().overlay;

    expect(result).toEqual({ created: 1, enriched: 1 });
    expect(overlay.genreDetails['Нуар']).toEqual({
      description: 'Новое описание',
      landmarks: ['Новый ориентир'],
    });
    // Синоним сводится к канону единой таксономии.
    expect(overlay.customGenres).toContain('Постмодернизм');
    expect(overlay.genreDetails['Постмодернизм']).toEqual({
      description: 'Гибрид вымысла и правды',
    });
  });

  it('applyPresetsBatch создаёт пресеты с id', () => {
    const result = applyPresetsBatch([{ name: 'Сухой нуар', genre: 'Нуар', style }], []);
    const presets = useLibraryStore.getState().overlay.stylePresets;

    expect(result).toEqual({ created: 1, updated: 0 });
    expect(presets).toHaveLength(1);
    expect(presets[0].id).toBeTruthy();
    expect(presets[0].genre).toBe('Нуар');
  });

  it('applyPresetsBatch обновляет пресет с тем же именем по id', () => {
    applyPresetsBatch([{ name: 'Сухой нуар', genre: 'Нуар', style }], []);
    const [existing] = useLibraryStore.getState().overlay.stylePresets;

    const result = applyPresetsBatch(
      [{ name: 'Сухой нуар', genre: 'Детектив', style: { ...style, tonality: 'Ледяная' } }],
      [existing]
    );

    const presets = useLibraryStore.getState().overlay.stylePresets;

    expect(result).toEqual({ created: 0, updated: 1 });
    expect(presets).toHaveLength(1);
    expect(presets[0].id).toBe(existing.id);
    expect(presets[0].genre).toBe('Детектив');
    expect(presets[0].style.tonality).toBe('Ледяная');
  });

  it('пустые пачки не трогают стор', () => {
    expect(applyPresetsBatch([], [])).toEqual({ created: 0, updated: 0 });
    expect(useLibraryStore.getState().overlay.stylePresets).toHaveLength(0);
  });
});

describe('resolveImportChannel', () => {
  it('по умолчанию выбирает API при наличии ключа и внешний чат без него', () => {
    expect(resolveImportChannel(null, true)).toBe('api');
    expect(resolveImportChannel(null, false)).toBe('external');
    expect(resolveImportChannel(undefined, true)).toBe('api');
  });

  it('уважает сохранённый внешний канал', () => {
    expect(resolveImportChannel('external', true)).toBe('external');
    expect(resolveImportChannel('external', false)).toBe('external');
  });

  it('сохранённый API без ключа сводит к внешнему чату', () => {
    expect(resolveImportChannel('api', true)).toBe('api');
    expect(resolveImportChannel('api', false)).toBe('external');
  });

  it('сессия рабочей зоны сильнее сохранённой привычки', () => {
    // «Работаю через чат» в зоне перебивает прошлый выбор: иначе сегмент в строке
    // действий выглядел бы обманом.
    expect(resolveImportChannel('api', true, 'external')).toBe('external');
    expect(resolveImportChannel(null, true, 'external')).toBe('external');
    expect(resolveImportChannel('external', true, 'api')).toBe('api');
  });

  it('«API» в сессии без ключа сводится к внешнему чату, а не к обещанию', () => {
    expect(resolveImportChannel(null, false, 'api')).toBe('external');
    expect(resolveImportChannel('external', false, 'api')).toBe('external');
  });

  it('«Пайплайн» в сессии — это «как настроено»: привычка снова в силе', () => {
    expect(resolveImportChannel('external', true, 'pipeline')).toBe('external');
    expect(resolveImportChannel('api', true, 'pipeline')).toBe('api');
    expect(resolveImportChannel(null, true, 'pipeline')).toBe('api');
  });
});
