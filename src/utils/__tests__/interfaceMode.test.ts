import { describe, expect, it } from 'vitest';
import {
  filterIssuesForInterface,
  resolveInterfaceVisibility,
} from '../interfaceMode';
import {
  isSettingsEntryVisible,
  isSettingsSectionVisible,
  findSettingsEntry,
} from '../../data/settingsRegistry';

describe('видимость интерфейса', () => {
  it('лёгкий режим скрывает ИИ и экспертные разделы всегда', () => {
    const visible = resolveInterfaceVisibility({
      complexity: 'light',
      hasAnyKey: true,
      bookUsesAi: true,
    });
    expect(visible).toMatchObject({
      allowAiConfig: false,
      showAi: false,
      showExpert: false,
    });
  });

  it('стандартный показывает ИИ только при подключённом ИИ', () => {
    expect(
      resolveInterfaceVisibility({ complexity: 'standard', hasAnyKey: false, bookUsesAi: false })
        .showAi
    ).toBe(false);
    expect(
      resolveInterfaceVisibility({ complexity: 'standard', hasAnyKey: true, bookUsesAi: false })
        .showAi
    ).toBe(true);
    expect(
      resolveInterfaceVisibility({ complexity: 'standard', hasAnyKey: false, bookUsesAi: true })
        .showAi
    ).toBe(true);
    expect(
      resolveInterfaceVisibility({ complexity: 'standard', hasAnyKey: false, bookUsesAi: true })
        .showExpert
    ).toBe(false);
  });

  it('расширенный открывает экспертные разделы, но ИИ всё равно зависит от подключения', () => {
    const visible = resolveInterfaceVisibility({
      complexity: 'extended',
      hasAnyKey: false,
      bookUsesAi: false,
    });
    expect(visible.allowAiConfig).toBe(true);
    expect(visible.showExpert).toBe(true);
    expect(visible.showAi).toBe(false);
  });
});

describe('предупреждения без ИИ и догадки при нехватке данных', () => {
  const issues = [
    { code: 'no-brief', certainty: 'deterministic' },
    { code: 'analysis-missing', certainty: 'low-data' },
    { code: 'chapter-plan-no-text', certainty: 'high' },
  ];

  it('без ИИ список пуст', () => {
    expect(filterIssuesForInterface(issues, false)).toEqual([]);
  });

  it('с ИИ скрываются low-data и отсутствие анализа', () => {
    expect(filterIssuesForInterface(issues, true)).toEqual([
      { code: 'no-brief', certainty: 'deterministic' },
      { code: 'chapter-plan-no-text', certainty: 'high' },
    ]);
  });
});

describe('видимость разделов и карточек настроек', () => {
  const base = { complex: true, allowAiConfig: false, showAi: false, showExpert: false };

  it('в лёгком остаются только вид и чтение и сохранение', () => {
    expect(isSettingsSectionVisible('interface', base)).toBe(true);
    expect(isSettingsSectionVisible('storage', base)).toBe(true);
    expect(isSettingsSectionVisible('about', base)).toBe(false);
    expect(isSettingsSectionVisible('service', base)).toBe(false);
    expect(isSettingsSectionVisible('advanced', base)).toBe(false);
    expect(isSettingsSectionVisible('errors', base)).toBe(false);
  });

  it('экспертные карточки скрыты без расширенного режима', () => {
    const standard = { ...base, allowAiConfig: true, showAi: true, showExpert: false };
    const settingsSection = findSettingsEntry('model-debug');
    const chats = findSettingsEntry('chats');
    const apiKeys = findSettingsEntry('api-keys');
    expect(settingsSection && isSettingsEntryVisible(settingsSection, standard)).toBe(false);
    expect(chats && isSettingsEntryVisible(chats, standard)).toBe(false);
    expect(apiKeys && isSettingsEntryVisible(apiKeys, standard)).toBe(true);

    const noAi = { ...base, allowAiConfig: true, showAi: false, showExpert: true };
    const stats = findSettingsEntry('api-stats');
    expect(stats && isSettingsEntryVisible(stats, noAi)).toBe(false);
  });
});
