import { describe, expect, it } from 'vitest';
import {
  browserFamily,
  detectMirrorSupport,
  readMirrorEnv,
  sanitizeFileSegment,
} from '../storage/mirrorSupport';

/**
 * Возможности зеркала — фундамент честных подписей в «Сохранности».
 *
 * Тест фиксирует то, что интерфейс обещает словами: OPFS есть во всех трёх
 * движках, выбор папки — только в Chromium, и текст «папка недоступна в этом
 * окружении» появляется именно там, где API выбора папки нет. Десктопной
 * сборки больше нет, поэтому «десктоп» не участвует ни в одном факте.
 */

const OPFS = { storage: { getDirectory: () => undefined } };

describe('detectMirrorSupport', () => {
  it('Chromium: OPFS и выбор папки', () => {
    const support = detectMirrorSupport({
      navigator: { ...OPFS, userAgent: 'Mozilla/5.0 (X11) Chrome/120.0.0.0 Safari/537.36' },
      showDirectoryPicker: () => undefined,
    });
    expect(support).toEqual({
      opfs: true,
      directoryPicker: true,
      browser: 'chromium',
    });
  });

  it('Safari: OPFS есть, папки нет', () => {
    const support = detectMirrorSupport({
      navigator: {
        ...OPFS,
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/17.0 Safari/605.1.15',
      },
    });
    expect(support.opfs).toBe(true);
    expect(support.directoryPicker).toBe(false);
    expect(support.browser).toBe('safari');
  });

  it('Firefox: OPFS есть, папки нет', () => {
    const support = detectMirrorSupport({
      navigator: { ...OPFS, userAgent: 'Mozilla/5.0 (X11; Linux) Gecko/20100101 Firefox/121.0' },
    });
    expect(support.opfs).toBe(true);
    expect(support.directoryPicker).toBe(false);
    expect(support.browser).toBe('firefox');
  });

  it('без OPFS и без папки — зеркало недоступно', () => {
    expect(detectMirrorSupport({})).toEqual({
      opfs: false,
      directoryPicker: false,
      browser: 'unknown',
    });
  });
});

describe('readMirrorEnv', () => {
  it('называет каждое условие выбора папки', () => {
    const facts = readMirrorEnv({
      navigator: {
        ...OPFS,
        userAgent: 'Mozilla/5.0 (X11) Chrome/120.0.0.0 Safari/537.36',
      },
      showDirectoryPicker: () => undefined,
      isSecureContext: true,
      indexedDB: {},
      top: 'окно',
      self: 'окно',
    });

    expect(facts).toEqual({
      browser: 'chromium',
      secureContext: true,
      embedded: false,
      directoryPicker: true,
      indexedDb: true,
      opfs: true,
    });
  });

  it('встроенное окно — отдельный факт, а не «папки нет»', () => {
    const facts = readMirrorEnv({ top: { окно: 'родитель' }, self: { окно: 'рамка' } });
    expect(facts.embedded).toBe(true);
  });

  it('без аргумента читает пустое окружение, а не падает', () => {
    // Node-прогон: `window` нет вовсе — все условия выбора папки «нет».
    const facts = readMirrorEnv();
    expect(facts).toMatchObject({
      browser: 'unknown',
      secureContext: false,
      embedded: false,
      directoryPicker: false,
      indexedDb: false,
    });
  });

  it('незащищённый адрес виден даже при живом API', () => {
    const facts = readMirrorEnv({ showDirectoryPicker: () => undefined, isSecureContext: false });
    expect(facts.directoryPicker).toBe(true);
    expect(facts.secureContext).toBe(false);
  });
});

describe('browserFamily', () => {
  it('Chrome на iOS считается Chromium: папки там всё равно нет', () => {
    expect(browserFamily('Mozilla/5.0 (iPhone) CriOS/120.0 Mobile Safari/604.1')).toBe(
      'chromium'
    );
  });

  it('пустая строка — unknown, а не «наверное Safari»', () => {
    expect(browserFamily(undefined)).toBe('unknown');
    expect(browserFamily('')).toBe('unknown');
  });
});

describe('sanitizeFileSegment', () => {
  it('выкидывает запрещённые в файловых системах символы', () => {
    expect(sanitizeFileSegment('Рукопись: часть 1/2')).toBe('Рукопись часть 1 2');
  });

  it('обрезает хвостовые точки и пробелы', () => {
    expect(sanitizeFileSegment('Книга...   ')).toBe('Книга');
  });

  it('ограничивает длину: длинное название не упирается в лимит пути', () => {
    expect(sanitizeFileSegment('я'.repeat(120))).toHaveLength(80);
  });

  it('пустое название даёт пустую строку — «Книга» подставляет вызывающий', () => {
    expect(sanitizeFileSegment('   ')).toBe('');
  });
});
