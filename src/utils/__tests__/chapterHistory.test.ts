import { describe, it, expect } from 'vitest';
import type { VersionSnapshot } from '../../types/book';
import {
  applyTextPatch,
  buildTextPatch,
  HISTORY_LIMIT,
  materializeSnapshot,
  pushSnapshot,
  shouldStoreFullSnapshot,
  trimHistory,
} from '../chapterHistory';

/**
 * Журнал версий главы: дельты вместо копий текста.
 *
 * Главный инвариант — **любой** срез материализуется в ровно тот текст, который
 * был в книге. Заодно проверяется схема хранения (baseline + патчи), обрезка до
 * пяти срезов и честное «версия недоступна» при обрыве цепочки.
 */

const LONG = 'Это длинная версия текста главы, в которой меняется всего одно слово.';
const LONG_EDITED = 'Это длинная версия текста главы, в которой меняется целое слово.';

/** Последовательность срезов: текст каждой версии по порядку (0 — самая старая). */
const VERSIONS = [
  'Первая версия текста главы.',
  'Первая версия текста главы с правкой.',
  'Первая версия текста главы с правкой и добавкой.',
  'Вторая версия: текст переписан почти целиком, чтобы проверить крупную правку.',
  'Вторая версия: текст переписан почти целиком, чтобы проверить крупную правку!',
  'Третья версия текста.',
];

/** Накопительная история: `VERSIONS[0]` — самый старый срез. */
function buildHistory(texts: readonly string[]): VersionSnapshot[] {
  return texts.reduce<VersionSnapshot[]>((history, text, index) => {
    return pushSnapshot({
      history,
      content: text,
      wordCount: text.split(/\s+/).length,
      description: `Версия ${index + 1}`,
      id: `v${index}`,
      timestamp: 1000 + index,
    });
  }, []);
}

describe('buildTextPatch / applyTextPatch', () => {
  it('патч возвращает исходный текст один в один', () => {
    const patch = buildTextPatch(LONG, LONG_EDITED);
    expect(applyTextPatch(LONG, patch)).toBe(LONG_EDITED);
  });

  it('совпадающие тексты дают пустой патч', () => {
    expect(buildTextPatch(LONG, LONG)).toEqual([]);
    expect(applyTextPatch(LONG, [])).toBe(LONG);
  });

  it('патч маленькой правки короткий, а не во всю главу', () => {
    const patch = buildTextPatch(LONG, LONG_EDITED);
    const changed = patch.reduce((acc, op) => acc + op.remove, 0);
    expect(changed).toBeLessThan(LONG.split(/\s+/).length / 2);
  });

  it('пустая строка и вставка с нуля не ломают патч', () => {
    expect(applyTextPatch('', buildTextPatch('', LONG))).toBe(LONG);
    expect(applyTextPatch(LONG, buildTextPatch(LONG, ''))).toBe('');
  });
});

describe('shouldStoreFullSnapshot', () => {
  it('правка больше 60 % текста хранится полным срезом', () => {
    const before = 'Короткий текст.';
    const after = 'Совершенно другой текст, в котором нет ни одного общего слова с прежним.';
    expect(shouldStoreFullSnapshot(before, after, buildTextPatch(before, after))).toBe(true);
  });

  it('маленькая правка остаётся патчем', () => {
    expect(
      shouldStoreFullSnapshot(LONG, LONG_EDITED, buildTextPatch(LONG, LONG_EDITED))
    ).toBe(false);
  });
});

describe('pushSnapshot: схема хранения', () => {
  it('первый срез в истории хранится целиком', () => {
    const history = buildHistory([VERSIONS[0]]);

    expect(history).toHaveLength(1);
    expect(history[0].content).toBe(VERSIONS[0]);
    expect(history[0].patch).toBeUndefined();
  });

  it('новые срезы хранятся патчами относительно соседа ниже', () => {
    const history = buildHistory(VERSIONS.slice(0, 3));

    expect(history).toHaveLength(3);
    expect(history[0].content).toBeUndefined();
    expect(history[0].patch?.length).toBeGreaterThan(0);
    expect(history[2].content).toBe(VERSIONS[0]);
  });

  it('каждый срез материализуется в свой текст', () => {
    const history = buildHistory(VERSIONS);

    VERSIONS.forEach((text, index) => {
      const id = `v${index}`;
      if (!history.some(snapshot => snapshot.id === id)) return;
      expect(materializeSnapshot(history, id)).toBe(text);
    });
  });

  it('срез без baseline и без патчей считается недоступным', () => {
    const history: VersionSnapshot[] = [{ id: 'broken', timestamp: 1, wordCount: 3 }];

    expect(materializeSnapshot(history, 'broken')).toBeNull();
    expect(materializeSnapshot(history, 'нет-такого')).toBeNull();
  });

  it('неполная цепочка (только «хвост») хранится полным срезом, а не патчем', () => {
    // В памяти один старый срез, хотя в журнале их три: голова неизвестна.
    const tail: VersionSnapshot = {
      id: 'tail',
      timestamp: 1,
      content: 'Самый старый текст.',
      wordCount: 3,
    };
    const history = pushSnapshot({
      history: [tail],
      historyCount: 3,
      content: 'Текущий текст после перезагрузки.',
      wordCount: 5,
      id: 'new',
      timestamp: 10,
    });

    expect(history[0].id).toBe('new');
    // Патч от хвоста испортил бы цепочку: срез обязан быть полным.
    expect(history[0].content).toBe('Текущий текст после перезагрузки.');
    expect(history[0].patch).toBeUndefined();
  });

  it('источник среза сохраняется как есть', () => {
    const history = pushSnapshot({
      history: [],
      content: 'Текст до правки.',
      wordCount: 3,
      source: 'manual',
      id: 'manual-1',
    });

    expect(history[0].source).toBe('manual');
  });
});

describe('trimHistory: обрезка журнала', () => {
  it('держит не больше пяти срезов и материализует новый baseline', () => {
    const history = buildHistory(VERSIONS);

    expect(history).toHaveLength(HISTORY_LIMIT);
    // Новый самый старый срез (v1) обязан стать полным — иначе цепочка патчей
    // останется без baseline.
    expect(history[HISTORY_LIMIT - 1].id).toBe('v1');
    expect(typeof history[HISTORY_LIMIT - 1].content).toBe('string');
    // И он по-прежнему читается как свой текст.
    expect(materializeSnapshot(history, 'v1')).toBe(VERSIONS[1]);
  });

  it('обрезка не портит остальные срезы', () => {
    const history = buildHistory(VERSIONS);

    expect(materializeSnapshot(history, 'v5')).toBe(VERSIONS[5]);
    expect(materializeSnapshot(history, 'v4')).toBe(VERSIONS[4]);
    expect(materializeSnapshot(history, 'v3')).toBe(VERSIONS[3]);
  });

  it('легаси-срезы с `content` читаются как есть', () => {
    const legacy: VersionSnapshot[] = [
      { id: 'old', timestamp: 1, content: 'Старый полный срез.', wordCount: 3 },
    ];

    expect(trimHistory(legacy)).toEqual(legacy);
    expect(materializeSnapshot(legacy, 'old')).toBe('Старый полный срез.');
  });

  it('пустая история не падает', () => {
    expect(trimHistory([])).toEqual([]);
  });
});
