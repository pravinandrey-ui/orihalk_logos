import { describe, expect, it } from 'vitest';
import { clearSelection, selectAllVisible, toggleInSet } from '../selection';

/**
 * Выбор в Библиотеке — чистые функции, поэтому проверяются без React.
 *
 * Правила простые, но именно на них держится режим выбора: отметка идемпотентна,
 * «выбрать все» не ломается на пустом списке, а снятие возвращает пустой набор.
 */
describe('toggleInSet', () => {
  it('отмечает и снимает одну запись', () => {
    const once = toggleInSet(new Set<string>(), 'Детектив');
    expect([...once]).toEqual(['Детектив']);

    const twice = toggleInSet(once, 'Детектив');
    expect(twice.size).toBe(0);
  });

  it('не мутирует исходный набор', () => {
    const source = new Set(['А']);
    toggleInSet(source, 'Б');
    expect([...source]).toEqual(['А']);
  });

  it('двойное переключение возвращает исходный набор', () => {
    // `toggleInSet` — именно «отметить/снять», а не «снять навсегда»: второе
    // нажатие по той же записи возвращает её. Поэтому у операции одно свойство —
    // круговое возвращение, а «снято дважды» идемпотентностью не является.
    const source = new Set(['А', 'Б']);
    const once = toggleInSet(source, 'Б');
    expect(once.has('Б')).toBe(false);
    const twice = toggleInSet(once, 'Б');
    expect([...twice]).toEqual(['А', 'Б']);
    expect(source.has('Б')).toBe(true);
  });
});

describe('selectAllVisible', () => {
  it('берёт все видимые записи', () => {
    expect(selectAllVisible(['А', 'Б', 'В']).size).toBe(3);
  });

  it('пустой список даёт пустой выбор, а не ошибку', () => {
    expect(selectAllVisible([]).size).toBe(0);
  });

  it('пропускает пустые идентификаторы', () => {
    expect([...selectAllVisible(['А', '', '  '])]).toEqual(['А']);
  });
});

describe('clearSelection', () => {
  it('возвращает пустой набор при каждом вызове', () => {
    const first = clearSelection();
    const second = clearSelection();
    expect(first.size).toBe(0);
    expect(second.size).toBe(0);
    expect(first).not.toBe(second);
  });
});
