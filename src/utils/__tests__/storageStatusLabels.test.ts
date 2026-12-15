import { describe, expect, it } from 'vitest';
import {
  FOLDER_PERMISSION_DENIED_TEXT,
  FOLDER_PICK_NOT_SHOWN_TEXT,
  folderPickErrorText,
  folderPickNotShownText,
  mirrorDiskLabel,
  mirrorEnvDetail,
} from '../storage/mirrorLabels';

/**
 * Подписи «Сохранения рукописи» — обещание интерфейса, поэтому проверяются
 * тестом.
 *
 * Требование: строка называет **оба** места по отдельности — копию в браузере
 * (OPFS) и папку автора, — а причина вместо загадки появляется там, где браузер
 * не умеет выбирать папку. Слитая формулировка «Копия в браузере» скрывала
 * исчезнувшую папку, поэтому её отсутствие теперь проверяется явно.
 */

const OLD_SYNC = new Date('2026-11-01T00:54:00').getTime();

const base = {
  state: 'idle' as const,
  lastSyncedAt: OLD_SYNC,
  folderLabel: null,
  hasFolder: false,
  needsPermission: false,
  folderWritten: null as boolean | null,
};

const BROWSER = {
  opfs: true,
  directoryPicker: true,
  browser: 'chromium' as const,
};

describe('mirrorDiskLabel', () => {
  it('называет копию в браузере и отдельно — что папка не выбрана', () => {
    const label = mirrorDiskLabel({ ...base, support: BROWSER });
    expect(label.text).toContain('в браузере (OPFS) записано в 00:54');
    expect(label.text).toContain('папка не выбрана');
    expect(label.tone).toBe('ok');
  });

  it('с выбранной папкой называет её и говорит, что файл записан', () => {
    const label = mirrorDiskLabel({
      ...base,
      support: BROWSER,
      hasFolder: true,
      folderLabel: 'Документы/Орихалк Логос',
      folderWritten: true,
    });
    expect(label.text).toBe(
      'в браузере (OPFS) записано в 00:54 · папка «Документы/Орихалк Логос» — файл записан'
    );
    expect(label.tone).toBe('ok');
  });

  it('провал записи в папку — ошибка, а не «записано»', () => {
    const label = mirrorDiskLabel({
      ...base,
      support: BROWSER,
      hasFolder: true,
      folderLabel: 'Рукописи/Орихалк Логос',
      folderWritten: false,
    });
    expect(label.text).toContain('файл не записан');
    expect(label.tone).toBe('error');
  });

  it('более новая версия в папке названа конфликтом, а не успешной записью', () => {
    const label = mirrorDiskLabel({
      ...base,
      support: BROWSER,
      hasFolder: true,
      folderLabel: 'Рукописи/Орихалк Логос',
      folderWritten: false,
      folderConflict: true,
    });
    expect(label.text).toContain('найдена более новая версия');
    expect(label.text).toContain('не перезаписан');
    expect(label.text).toContain('восстановите его вручную');
    expect(label.tone).toBe('error');
  });

  it('пока папка не получила разрешение, это сказано словами', () => {
    const label = mirrorDiskLabel({
      ...base,
      support: BROWSER,
      hasFolder: true,
      folderLabel: 'Рукописи/Орихалк Логос',
      needsPermission: true,
    });
    expect(label.text).toContain('нужно разрешение');
    expect(label.tone).toBe('pending');
  });

  it('потерянный доступ к папке назван потерей, а не «не выбрана»', () => {
    const label = mirrorDiskLabel({
      ...base,
      support: BROWSER,
      folderLabel: 'Рукописи/Орихалк Логос',
      hasFolder: false,
    });
    expect(label.text).toContain('доступ потерян');
    expect(label.text).not.toContain('папка не выбрана');
    expect(label.tone).toBe('pending');
  });

  it('без выбора папки называет причину и следующий шаг', () => {
    const label = mirrorDiskLabel({
      ...base,
      support: { opfs: true, directoryPicker: false, browser: 'firefox' },
    });
    expect(label.text).toContain('папка недоступна в этом окружении');
    expect(label.text).toContain('выгрузите бэкап вручную');
  });

  it('без OPFS честно говорит, что копии нет', () => {
    const label = mirrorDiskLabel({
      ...base,
      support: { opfs: false, directoryPicker: false, browser: 'unknown' },
    });
    expect(label.tone).toBe('error');
    expect(label.text).toContain('Копии в браузере нет');
  });

  it('подсказка «Где лежит копия» есть во всех состояниях', () => {
    for (const state of ['idle', 'writing', 'error', 'off'] as const) {
      const label = mirrorDiskLabel({ ...base, state, support: BROWSER });
      expect(label.detail).toContain('OPFS');
      expect(label.detail).toContain('Восстановить из папки');
    }
  });
});

describe('mirrorEnvDetail', () => {
  const facts = {
    browser: 'chromium' as const,
    secureContext: true,
    embedded: false,
    directoryPicker: true,
    indexedDb: true,
    opfs: true,
  };

  it('в хорошем окружении называет все три условия выбора папки', () => {
    const text = mirrorEnvDetail(facts);
    expect(text).toContain('Chromium');
    expect(text).toContain('адрес защищён');
    expect(text).toContain('отдельное окно');
    expect(text).toContain('выбор папки: есть');
    expect(text).toContain('копия в браузере: есть');
    expect(text).toContain('память папки: есть');
  });

  it('отдельное окно и встроенное — разные слова, а не «нет папки»', () => {
    const text = mirrorEnvDetail({ ...facts, embedded: true });
    expect(text).toContain('встроенное окно');
    expect(text).not.toContain('отдельное окно');
  });

  it('незащищённый адрес и отсутствие OPFS названы словами', () => {
    const text = mirrorEnvDetail({
      ...facts,
      secureContext: false,
      opfs: false,
      indexedDb: false,
    });
    expect(text).toContain('адрес не защищён');
    expect(text).toContain('копия в браузере: нет');
    expect(text).toContain('память папки: нет');
  });
});

describe('отказы выбора папки', () => {
  it('отказ разрешения называет и следующий шаг, и что копия в браузере жива', () => {
    expect(FOLDER_PERMISSION_DENIED_TEXT).toContain('не дал доступ на запись');
    expect(FOLDER_PERMISSION_DENIED_TEXT).toContain('Разрешить доступ');
    expect(FOLDER_PERMISSION_DENIED_TEXT).toContain('Копия в браузере продолжает работать');
  });

  it('SecurityError читается как «откройте в отдельном окне», а не «попробуйте ещё раз»', () => {
    const text = folderPickErrorText(Object.assign(new Error('нет'), { name: 'SecurityError' }));
    expect(text).toContain('https');
    expect(text).toContain('отдельном окне');
  });

  it('InvalidStateError называет встроенное окно', () => {
    const text = folderPickErrorText(Object.assign(new Error('нет'), { name: 'InvalidStateError' }));
    expect(text).toContain('встроенного окна');
  });

  it('«диалог не показан» называет причину и следующий шаг', () => {
    // «Закрыл» и «браузер не показал» — разные исходы с одним `AbortError`:
    // у второго обязана быть причина и шаг дальше, иначе это молчание.
    expect(FOLDER_PICK_NOT_SHOWN_TEXT).toContain('не показал диалог выбора папки');
    expect(FOLDER_PICK_NOT_SHOWN_TEXT).toContain('вернитесь в окно приложения и повторите');
    expect(FOLDER_PICK_NOT_SHOWN_TEXT).toContain('копия в браузере продолжает работать');
  });

  it('скрытая вкладка добавляет свой следующий шаг', () => {
    expect(folderPickNotShownText(true)).toContain('откройте приложение в отдельной вкладке');
    // Видимая вкладка не получает совет про вкладку: причина другая.
    expect(folderPickNotShownText(false)).toBe(FOLDER_PICK_NOT_SHOWN_TEXT);
  });
});
