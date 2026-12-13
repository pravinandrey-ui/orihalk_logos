import { describe, expect, it } from 'vitest';
import { TABS, isTabVisible, visibleTabs } from '../appHeaderTabsConstants';

/**
 * Разделы шапки и режим интерфейса — одно обещание, поэтому проверяются вместе.
 *
 * Реестр `TABS` живёт в компонентном слое (`components/layout`).
 */

describe('разделы шапки', () => {
  it('в едином режиме видны все разделы', () => {
    expect(visibleTabs()).toHaveLength(TABS.length);
  });

  it('любой раздел реестра доступен', () => {
    for (const tab of TABS) {
      expect(isTabVisible(tab.id)).toBe(true);
    }
  });

  it('в реестре нет пометок о скрытых разделах', () => {
    expect(TABS.filter(tab => 'expertOnly' in tab)).toEqual([]);
  });
});
