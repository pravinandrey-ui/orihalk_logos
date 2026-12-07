import { describe, expect, it } from 'vitest';
import { TABS, isTabVisible, visibleTabs } from '../appHeaderTabsConstants';

/**
 * Разделы шапки и режим интерфейса — одно обещание, поэтому проверяются вместе.
 *
 * Реестр `TABS` живёт в компонентном слое (`components/layout`), а режим — в
 * `utils/uiMode`; тест «что скрыто» стоит там, где реестр, иначе `utils`-тест
 * импортирует компонентный файл.
 */

describe('разделы в простом режиме', () => {
  it('остаются четыре раздела: написание, книги, Библия, настройки', () => {
    expect(visibleTabs('simple').map(tab => tab.id)).toEqual([
      'workspace',
      'projects',
      'bible',
      'settings',
    ]);
  });

  it('в экспертном режиме видны все разделы шапки', () => {
    expect(visibleTabs('expert')).toHaveLength(TABS.length);
  });

  it('ссылка в скрытый раздел не считается доступной', () => {
    expect(isTabVisible('analytics', 'simple')).toBe(false);
    expect(isTabVisible('details', 'simple')).toBe(false);
    expect(isTabVisible('workspace', 'simple')).toBe(true);
    expect(isTabVisible('details', 'expert')).toBe(true);
  });

  it('скрытые разделы помечены в единственном реестре', () => {
    const hidden = TABS.filter(tab => tab.expertOnly).map(tab => tab.id);
    expect(hidden).toEqual(['analytics', 'details']);
  });
});
