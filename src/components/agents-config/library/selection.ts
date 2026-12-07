import { useCallback, useEffect, useState } from 'react';

/**
 * Режим выбора Библиотеки: состояние сессии, а не книги и не настройка.
 *
 * Почему отдельный модуль: выбор нужен трём под-вкладкам, а правила у него
 * общие и легко проверяемые без React — режим включается кнопкой «Выбрать»,
 * выход очищает выбор, смена под-вкладки сбрасывает и то и другое.
 *
 * Чистые функции (`toggleInSet`, `selectAllVisible`, `clearSelection`)
 * идемпотентны: повторное «снять» или «выбрать все» на пустом списке не ломает
 * набор, поэтому кнопки можно жать сколько угодно.
 */

/** Отметить/снять одну запись. Возвращает **новый** набор. */
export function toggleInSet(current: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(current);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** Набор из всех видимых записей: «Выбрать все» в режиме выбора. */
export function selectAllVisible(ids: readonly string[]): Set<string> {
  return new Set(ids.filter(id => typeof id === 'string' && id.trim().length > 0));
}

/** Пустой выбор: выход из режима и смена под-вкладки сбрасывают его целиком. */
export function clearSelection(): Set<string> {
  return new Set<string>();
}

interface LibrarySelection {
  /** Режим выбора включён: только теперь в строках появляются чекбоксы. */
  selectMode: boolean;
  selected: Set<string>;
  /** Клик по строке в режиме выбора: отметить/снять. */
  toggle: (id: string) => void;
  /** Отметить все видимые записи (типичный сценарий «скрыть всё найденное»). */
  selectAll: (ids: readonly string[]) => void;
  /** Снять текущий выбор, оставаясь в режиме. */
  deselectAll: () => void;
  /** Войти в режим выбора. */
  enter: () => void;
  /** Выйти из режима — вместе с выбором. */
  exit: () => void;
}

/**
 * Состояние выбора под-вкладки.
 *
 * `resetKey` — идентификатор вкладки: смена под-вкладки сбрасывает фокус и режим
 * выбора, иначе панель показала бы запись, которой в списке уже нет.
 */
export function useLibrarySelection(resetKey: string): LibrarySelection {
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(clearSelection);

  useEffect(() => {
    setSelectMode(false);
    setSelected(clearSelection());
  }, [resetKey]);

  const toggle = useCallback((id: string) => {
    setSelected(prev => toggleInSet(prev, id));
  }, []);

  const selectAll = useCallback((ids: readonly string[]) => {
    setSelected(selectAllVisible(ids));
  }, []);

  const deselectAll = useCallback(() => setSelected(clearSelection()), []);

  const enter = useCallback(() => setSelectMode(true), []);

  const exit = useCallback(() => {
    setSelectMode(false);
    setSelected(clearSelection());
  }, []);

  return { selectMode, selected, toggle, selectAll, deselectAll, enter, exit };
}
