import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  getBoolPref,
  getCollapsedSections,
  getEditorPrefs,
  isMetaRowVisible,
  setBoolPref,
  setEditorPref,
  setSectionCollapsed,
} from '../uiPrefs';
import { STORAGE_KEYS } from '../storageKeys';
import { stubWebStorage } from '../../test/helpers/storage';

let storage: Storage;

beforeEach(() => {
  storage = stubWebStorage().local;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('uiPrefs', () => {
  it('возвращает значение по умолчанию, когда ключа нет', () => {
    expect(getBoolPref('missing')).toBe(false);
    expect(getBoolPref('missing', true)).toBe(true);
  });

  it('пишет и читает булево значение', () => {
    setBoolPref('open', true);
    expect(storage.getItem('open')).toBe('1');
    expect(getBoolPref('open')).toBe(true);

    setBoolPref('open', false);
    expect(storage.getItem('open')).toBe('0');
    expect(getBoolPref('open')).toBe(false);
  });

  it('возвращает значение по умолчанию при недоступном хранилище', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(getBoolPref('missing', true)).toBe(true);
    expect(() => setBoolPref('open', true)).not.toThrow();
  });

});

describe('свёрнутые секции правой панели', () => {
  it('по умолчанию не свёрнуто ничего', () => {
    expect(getCollapsedSections()).toEqual({});
  });

  it('помнит одну секцию, не теряя соседние', () => {
    setSectionCollapsed('summary', true);
    setSectionCollapsed('ideas', true);
    // Повторная запись перезаписывает только свою секцию.
    setSectionCollapsed('summary', false);

    expect(getCollapsedSections()).toEqual({ summary: false, ideas: true });
    expect(JSON.parse(storage.getItem(STORAGE_KEYS.contextSections) ?? '{}')).toEqual({
      summary: false,
      ideas: true,
    });
  });

  it('битая запись и чужие значения читаются как «ничего не свёрнуто»', () => {
    storage.setItem(STORAGE_KEYS.contextSections, 'не json');
    expect(getCollapsedSections()).toEqual({});

    storage.setItem(STORAGE_KEYS.contextSections, '[true, false]');
    expect(getCollapsedSections()).toEqual({});

    // Не-булевы значения отбрасываются: секция снова считается раскрытой.
    storage.setItem(STORAGE_KEYS.contextSections, '{"summary":"yes","ideas":true}');
    expect(getCollapsedSections()).toEqual({ ideas: true });
  });

  it('не падает при недоступном хранилище', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(getCollapsedSections()).toEqual({});
    expect(() => setSectionCollapsed('summary', true)).not.toThrow();
  });
});

describe('настройки редактора', () => {
  it('старая запись без новых полей читается как «Авто»', () => {
    // Запись до этой итерации: только режим и свёрнутость рейла.
    storage.setItem(STORAGE_KEYS.editorPrefs, JSON.stringify({ mode: 'markup', railCollapsed: false }));

    expect(getEditorPrefs()).toEqual({
      mode: 'markup',
      textAlign: 'justify',
      textAlignExplicit: false,
      railCollapsed: false,
      metaRow: 'auto',
      metaAfterProse: true,
      fontFamily: 'literata',
      fontSize: 16,
      lineHeight: 1.85,
      footnotes: 'right',
    });
  });

  it('читает шрифт рукописи и откатывает неизвестные значения к дефолту', () => {
    expect(getEditorPrefs()).toMatchObject({
      fontFamily: 'literata',
      fontSize: 16,
      lineHeight: 1.85,
    });
    storage.setItem(
      STORAGE_KEYS.editorPrefs,
      JSON.stringify({ fontFamily: 'georgia', fontSize: 20, lineHeight: 1.7 })
    );
    expect(getEditorPrefs()).toMatchObject({
      fontFamily: 'georgia',
      fontSize: 20,
      lineHeight: 1.7,
    });
    storage.setItem(
      STORAGE_KEYS.editorPrefs,
      JSON.stringify({ fontFamily: 'comic', fontSize: 99, lineHeight: 3 })
    );
    expect(getEditorPrefs()).toMatchObject({
      fontFamily: 'literata',
      fontSize: 16,
      lineHeight: 1.85,
    });
  });

  it('сохраняет выбранный шрифт рукописи', () => {
    setEditorPref('fontFamily', 'inter');
    setEditorPref('fontSize', 20);
    setEditorPref('lineHeight', 2);
    expect(getEditorPrefs()).toMatchObject({
      fontFamily: 'inter',
      fontSize: 20,
      lineHeight: 2,
    });
  });

  it('по умолчанию выключает прозу по ширине, а явный left уважает', () => {
    expect(getEditorPrefs().textAlign).toBe('justify');
    // Легаси-запись без флага: старый дефолт `left` не считается выбором.
    storage.setItem(STORAGE_KEYS.editorPrefs, JSON.stringify({ textAlign: 'left' }));
    expect(getEditorPrefs().textAlign).toBe('justify');
    storage.setItem(
      STORAGE_KEYS.editorPrefs,
      JSON.stringify({ textAlign: 'left', textAlignExplicit: true })
    );
    expect(getEditorPrefs().textAlign).toBe('left');
    storage.setItem(STORAGE_KEYS.editorPrefs, JSON.stringify({ textAlign: 'center' }));
    expect(getEditorPrefs().textAlign).toBe('justify');
  });

  it('правка выравнивания запоминает явный выбор', () => {
    setEditorPref('textAlign', 'left');
    expect(getEditorPrefs()).toMatchObject({ textAlign: 'left', textAlignExplicit: true });
  });

  it('битое значение и чужие поля не ломают чтение', () => {
    storage.setItem(STORAGE_KEYS.editorPrefs, 'не json');
    expect(getEditorPrefs().metaRow).toBe('auto');

    storage.setItem(STORAGE_KEYS.editorPrefs, JSON.stringify({ metaRow: 'иногда' }));
    expect(getEditorPrefs().metaRow).toBe('auto');
  });

  it('пишет одно поле, не теряя остальные', () => {
    setEditorPref('metaRow', 'hidden');
    expect(getEditorPrefs()).toMatchObject({ mode: 'rich', metaRow: 'hidden', metaAfterProse: true });

    setEditorPref('metaAfterProse', false);
    expect(getEditorPrefs()).toMatchObject({ metaRow: 'hidden', metaAfterProse: false });
  });

  it('«Авто» скрывает строку объёма только на телефоне', () => {
    const base = getEditorPrefs();
    expect(isMetaRowVisible({ ...base, metaRow: 'auto' }, true)).toBe(false);
    expect(isMetaRowVisible({ ...base, metaRow: 'auto' }, false)).toBe(true);
    // Явный выбор пользователя сильнее плотности.
    expect(isMetaRowVisible({ ...base, metaRow: 'always' }, true)).toBe(true);
    expect(isMetaRowVisible({ ...base, metaRow: 'hidden' }, false)).toBe(false);
  });
});
