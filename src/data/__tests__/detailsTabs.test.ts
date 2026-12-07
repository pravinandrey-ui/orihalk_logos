import { describe, expect, it } from 'vitest';
import { DETAILS_TAB_LABELS, LIBRARY_TAB_LABELS, WORKSHOP_TAB_LABELS } from '../detailsTabs';
import { SETTINGS_ENTRIES } from '../settingsRegistry';

/**
 * Страж словаря раздела «Детали».
 *
 * Один раздел — одно имя. Подписи под-вкладок живут в `data/detailsTabs`, а
 * поиск настроек ведёт в те же места: если заголовок записи разошёлся с
 * подписью таба, автор ищет «Внешние промпты», а находит «Промпт-мастерскую» —
 * то самое четвёртое имя одного раздела, из-за которого заводился словарь.
 */
const titleOf = (id: string): string | undefined =>
  SETTINGS_ENTRIES.find(entry => entry.id === id)?.title;

describe('словарь раздела «Детали»', () => {
  it('подписи под-вкладок совпадают с заголовками в поиске настроек', () => {
    expect(titleOf('agents')).toBe(DETAILS_TAB_LABELS.agents);
    expect(titleOf('pipelines')).toBe(DETAILS_TAB_LABELS.pipelines);
    expect(titleOf('external')).toBe(DETAILS_TAB_LABELS.external);
    expect(titleOf('library')).toBe(DETAILS_TAB_LABELS.library);
  });

  it('имена под-вкладок не повторяют друг друга', () => {
    const labels = Object.values(DETAILS_TAB_LABELS);
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels).toContain('Промпт-мастерская');
  });

  it('шестая под-вкладка мастерской называется «Проверка разбора»', () => {
    expect(WORKSHOP_TAB_LABELS.sandbox).toBe('Проверка разбора');
    expect(Object.values(WORKSHOP_TAB_LABELS)).not.toContain('Песочница разбора');
  });

  it('манеры Библиотеки названы манерами, а не пресетами пайплайнов', () => {
    expect(LIBRARY_TAB_LABELS.manners).toBe('Манеры');
    expect(Object.values(LIBRARY_TAB_LABELS)).not.toContain('Авторские стили');
  });

  it('шаблона промпта авторов больше нет: каталог удалён', () => {
    expect(Object.keys(WORKSHOP_TAB_LABELS)).not.toContain('authors');
  });
});
