import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyImportLibraryEntry,
  findImportLibraryRecords,
  importLibrarySource,
  importPresetName,
  planImportLibrary,
  removeImportLibraryEntry,
  removeImportLibraryRecords,
  renameImportPreset,
} from '../bookImport/libraryRegistration';
import { EMPTY_OVERLAY } from '../catalogOverlay';
import { useLibraryStore } from '../../stores/useLibraryStore';
import { stubWebStorage } from '../../test/helpers/storage';
import type { StyleOperators } from '../../data/schemas';
import type { Book } from '../../types/book';

/**
 * Регистрация жанра и манеры импортированной книги.
 *
 * Тест держит пять обещаний, каждое из которых иначе стало бы порчей
 * справочника: канонический жанр не становится «Своим», неизвестный становится,
 * повторный импорт не плодит записи, снятие возвращает оверлей к состоянию до
 * регистрации и работает **по факту записи** (`findImportLibraryRecords`), а не
 * по памяти экрана.
 */

const STYLE: StyleOperators = {
  syntax: 'Короткие рубленые фразы',
  lexicon: 'Сухая предметная лексика',
  metaphor: 'Редкая, приземлённая',
  tempo: 'средний',
  pov: 'Третье лицо',
  tonality: 'Холодная ирония',
  antiPatterns: ['пафос'],
};

const SOURCE = {
  title: 'Тихий роман',
  genre: 'Политическая фантастика',
  style: STYLE,
};

function overlayState() {
  return useLibraryStore.getState().overlay;
}

beforeEach(() => {
  stubWebStorage();
  useLibraryStore.setState({ overlay: { ...EMPTY_OVERLAY, genreDetails: {} }, history: [] });
});

describe('planImportLibrary', () => {
  it('неизвестный жанр регистрируется, пресет называется «Манера: <книга>»', () => {
    const plan = planImportLibrary(SOURCE, overlayState(), () => false);
    expect(plan.genre).toEqual({ name: 'Политическая фантастика', create: true });
    expect(plan.preset).toMatchObject({
      name: 'Манера: Тихий роман',
      genre: 'Политическая фантастика',
      style: STYLE,
    });
  });

  it('канонический жанр не превращается в «Свой»', () => {
    const plan = planImportLibrary(SOURCE, overlayState(), () => true);
    expect(plan.genre).toEqual({ name: 'Политическая фантастика', create: false });
  });

  it('жанр, уже добавленный своим, второй записи не требует', () => {
    useLibraryStore.setState({
      overlay: { ...EMPTY_OVERLAY, customGenres: ['Политическая фантастика'] },
    });
    const plan = planImportLibrary(SOURCE, overlayState(), () => false);
    expect(plan.genre?.create).toBe(false);
  });

  it('без манеры пресета нет — честная строка «добавлен только жанр»', () => {
    const plan = planImportLibrary({ ...SOURCE, style: null }, overlayState(), () => false);
    expect(plan.preset).toBeNull();
    expect(plan.genre?.create).toBe(true);
  });

  it('пустой жанр не создаёт записи', () => {
    const plan = planImportLibrary({ ...SOURCE, genre: '   ' }, overlayState(), () => false);
    expect(plan.genre).toBeNull();
  });

  it('имя пресета не пустое даже у книги без названия', () => {
    expect(importPresetName('   ')).toBe('Манера: Загруженная книга');
  });
});

describe('applyImportLibraryEntry', () => {
  it('канонический жанр не попадает в customGenres, манера попадает', () => {
    const plan = planImportLibrary(SOURCE, overlayState(), () => true);
    applyImportLibraryEntry(plan);

    const overlay = overlayState();
    expect(overlay.customGenres).not.toContain('Политическая фантастика');
    expect(overlay.stylePresets.map(preset => preset.name)).toEqual([
      'Манера: Тихий роман',
    ]);
  });

  it('неизвестный жанр становится своим вместе с пресетом', () => {
    applyImportLibraryEntry(planImportLibrary(SOURCE, overlayState(), () => false));

    const overlay = overlayState();
    expect(overlay.customGenres).toContain('Политическая фантастика');
    expect(overlay.stylePresets).toHaveLength(1);
  });

  it('повторный вызов ничего не дублирует', () => {
    const plan = planImportLibrary(SOURCE, overlayState(), () => false);
    applyImportLibraryEntry(plan);
    applyImportLibraryEntry(plan);
    applyImportLibraryEntry(plan);

    const overlay = overlayState();
    expect(overlay.customGenres.filter(genre => genre === 'Политическая фантастика')).toHaveLength(
      1
    );
    expect(overlay.stylePresets).toHaveLength(1);
  });
});

describe('removeImportLibraryEntry', () => {
  it('возвращает оверлей к состоянию до регистрации', () => {
    const before = JSON.stringify(overlayState());
    const plan = planImportLibrary(SOURCE, overlayState(), () => false);

    applyImportLibraryEntry(plan);
    expect(overlayState().customGenres).toContain('Политическая фантастика');

    removeImportLibraryEntry(plan);
    expect(JSON.stringify(overlayState())).toBe(before);
  });

  it('канонический жанр снятие не удаляет: его добавляли не мы', () => {
    const plan = planImportLibrary(SOURCE, overlayState(), () => true);
    applyImportLibraryEntry(plan);
    removeImportLibraryEntry(plan);

    const overlay = overlayState();
    expect(overlay.customGenres).toEqual([]);
    expect(overlay.stylePresets).toEqual([]);
  });
});

describe('importLibrarySource', () => {
  const book = {
    id: 'b1',
    title: 'Тихий роман',
    genre: 'Политическая фантастика',
    styleConfig: {
      selectedGenres: ['Политическая фантастика'],
      selectedAuthors: [
        { authorName: 'Манера загруженной книги', weight: 100, styleProfile: { style: STYLE } },
      ],
    },
  } as unknown as Book;

  it('берёт жанр книги и операторы манеры', () => {
    const source = importLibrarySource(book);
    expect(source.title).toBe('Тихий роман');
    expect(source.genre).toBe('Политическая фантастика');
    expect(source.style).toEqual(STYLE);
  });

  it('без манеры отдаёт `null`, а не выдуманный профиль', () => {
    const source = importLibrarySource({ ...book, styleConfig: undefined } as unknown as Book);
    expect(source.style).toBeNull();
  });
});

describe('findImportLibraryRecords', () => {
  it('на пустом оверлее записей нет', () => {
    expect(findImportLibraryRecords(SOURCE, overlayState())).toEqual({
      genre: null,
      preset: null,
    });
  });

  it('повторный импорт находит уже лежащие записи, а не «добавляет заново»', () => {
    const plan = planImportLibrary(SOURCE, overlayState(), () => false);
    applyImportLibraryEntry(plan);
    // Импорт во второй раз: план тот же, но оверлей уже содержит записи.
    applyImportLibraryEntry(plan);

    const records = findImportLibraryRecords(SOURCE, overlayState());
    expect(records.genre).toEqual({ name: 'Политическая фантастика' });
    expect(records.preset?.name).toBe('Манера: Тихий роман');
    expect(overlayState().customGenres).toHaveLength(1);
    expect(overlayState().stylePresets).toHaveLength(1);
  });

  it('канонический жанр в записях не появляется: его в `customGenres` нет', () => {
    applyImportLibraryEntry(planImportLibrary(SOURCE, overlayState(), () => true));

    const records = findImportLibraryRecords(SOURCE, overlayState());
    expect(records.genre).toBeNull();
    expect(records.preset?.name).toBe('Манера: Тихий роман');
  });
});

describe('renameImportPreset', () => {
  it('переименовывает запись вслед за книгой и сохраняет её операторы', () => {
    applyImportLibraryEntry(planImportLibrary(SOURCE, overlayState(), () => false));

    expect(renameImportPreset('Тихий роман', 'Тихий роман: часть 2')).toBe(true);

    const presets = overlayState().stylePresets;
    expect(presets.map(preset => preset.name)).toEqual(['Манера: Тихий роман: часть 2']);
    expect(presets[0].style).toEqual(STYLE);
  });

  it('при занятом новом имени отказывает: две одноимённые записи сделали бы ссылку неоднозначной', () => {
    applyImportLibraryEntry(planImportLibrary(SOURCE, overlayState(), () => false));
    useLibraryStore.getState().addPreset({ name: 'Манера: Новое имя', style: STYLE });

    expect(renameImportPreset('Тихий роман', 'Новое имя')).toBe(false);

    const names = overlayState().stylePresets.map(preset => preset.name);
    expect(names).toContain('Манера: Тихий роман');
    expect(names.filter(name => name === 'Манера: Новое имя')).toHaveLength(1);
  });

  it('без записи отвечает `false`: писать нечего', () => {
    expect(renameImportPreset('Книга без импорта', 'Другое имя')).toBe(false);
    expect(overlayState().stylePresets).toEqual([]);
  });

  it('похожее, но не точное имя — чужая запись, её не трогаем', () => {
    useLibraryStore.getState().addPreset({ name: 'Манера: Тихий роман (черновик)', style: STYLE });

    expect(renameImportPreset('Тихий роман', 'Новое имя')).toBe(false);
  });

  it('то же название — не переименование', () => {
    applyImportLibraryEntry(planImportLibrary(SOURCE, overlayState(), () => false));

    expect(renameImportPreset('Тихий роман', '  Тихий роман ')).toBe(false);
  });
});

describe('removeImportLibraryRecords', () => {
  it('снимает свой жанр и пресет по факту записи', () => {
    applyImportLibraryEntry(planImportLibrary(SOURCE, overlayState(), () => false));
    removeImportLibraryRecords(findImportLibraryRecords(SOURCE, overlayState()));

    expect(overlayState().customGenres).toEqual([]);
    expect(overlayState().stylePresets).toEqual([]);
  });

  it('снимает только записи импорта: чужая запись Библиотеки остаётся', () => {
    useLibraryStore.getState().addPreset({ name: 'Другой пресет', style: STYLE });
    applyImportLibraryEntry(planImportLibrary(SOURCE, overlayState(), () => false));
    removeImportLibraryRecords(findImportLibraryRecords(SOURCE, overlayState()));

    expect(overlayState().customGenres).toEqual([]);
    expect(overlayState().stylePresets.map(preset => preset.name)).toEqual(['Другой пресет']);
  });

  it('повторное снятие ничего не ломает', () => {
    applyImportLibraryEntry(planImportLibrary(SOURCE, overlayState(), () => false));
    const records = findImportLibraryRecords(SOURCE, overlayState());
    removeImportLibraryRecords(records);
    const before = JSON.stringify(overlayState());
    removeImportLibraryRecords(records);

    expect(JSON.stringify(overlayState())).toBe(before);
  });
});
