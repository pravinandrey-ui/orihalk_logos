import { describe, expect, it } from 'vitest';
import {
  LIBRARY_ACTION_ORDER,
  LIBRARY_ROW_ACTIONS,
  TONE_CLASS,
  type LibraryRowActionId,
} from '../libraryActions';

/**
 * Реестр действий строки Библиотеки.
 *
 * Одинаковый вид «Авторов», «Жанров» и «Пресетов» держится на данных: иконка,
 * подпись, подсказка и тон каждой кнопки живут здесь. Забытая запись — это кнопка
 * без иконки или без доступного имени, поэтому тест проверяет полноту реестра.
 */
describe('LIBRARY_ROW_ACTIONS', () => {
  it('у каждого действия есть иконка, подпись, подсказка и тон', () => {
    for (const id of LIBRARY_ACTION_ORDER) {
      const meta = LIBRARY_ROW_ACTIONS[id];
      expect(meta, `нет действия «${id}»`).toBeTruthy();
      expect(meta.icon).toBeTruthy();
      expect(meta.label.length).toBeGreaterThan(0);
      expect(meta.hint.length).toBeGreaterThan(0);
      expect(TONE_CLASS[meta.tone].length).toBeGreaterThan(0);
    }
  });

  it('в реестре нет действий вне жёсткого порядка', () => {
    expect(Object.keys(LIBRARY_ROW_ACTIONS).sort()).toEqual([...LIBRARY_ACTION_ORDER].sort());
  });

  it('порядок не дублирует действия', () => {
    expect(new Set(LIBRARY_ACTION_ORDER).size).toBe(LIBRARY_ACTION_ORDER.length);
  });

  it('разворота строки в реестре нет: операторы всегда в панели', () => {
    const ids: LibraryRowActionId[] = LIBRARY_ACTION_ORDER;
    expect(ids).not.toContain('expand' as LibraryRowActionId);
    expect(Object.keys(LIBRARY_ROW_ACTIONS)).not.toContain('expand');
  });
});
