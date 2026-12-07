import { useMediaQuery } from './useMediaQuery';
import { useUiDensity } from './useUiDensity';

/**
 * Слот боковой панели: встроенная колонка, выдвижная поверх текста или никак.
 *
 * `none` — панель не рисуется вовсе: на телефоне её место занимает нижняя
 * вкладка и лист (`MobilePanels`).
 */
type SidePanelSlot = 'inline' | 'overlay' | 'none';

interface SidePanelMode {
  left: SidePanelSlot;
  right: SidePanelSlot;
}

/** Ширина, на которой дерево глав встаёт колонкой (совпадает с `lg` в Tailwind). */
const NAV_COLUMN_MEDIA_QUERY = '(min-width: 1024px)';

/** Ширина, на которой колонкой встаёт и контекст (совпадает с `xl`). */
const CONTEXT_COLUMN_MEDIA_QUERY = '(min-width: 1280px)';

/**
 * Раскладка боковых панелей рабочей зоны — **один** источник правды о ширине.
 *
 * Раньше колонки включались CSS-классами `lg`/`xl`, а кнопки в шапке — вариантом
 * `phone:`. Из-за этого на 900px с плотностью «Полная» не было ни колонок, ни
 * кнопок: панели были недоступны совсем. Теперь решает **слот**, а не ширина
 * класса в разметке:
 *
 * | Плотность  | Ширина     | Дерево глав | Контекст  |
 * |------------|------------|-------------|-----------|
 * | Полная     | ≥1280      | колонка     | колонка   |
 * | Полная     | 1024–1279  | колонка     | выдвижная |
 * | Полная     | <1024      | выдвижная   | выдвижная |
 * | Компактная | любая      | нет (`none`, нижняя вкладка + лист) | так же |
 *
 * Компактная плотность — осознанный выбор пользователя, поэтому она сильнее
 * ширины окна: на большом экране с «Компактной» панелей-колонок тоже нет.
 */
export function useSidePanelMode(): SidePanelMode {
  const { isCompact } = useUiDensity();
  const navColumn = useMediaQuery(NAV_COLUMN_MEDIA_QUERY);
  const contextColumn = useMediaQuery(CONTEXT_COLUMN_MEDIA_QUERY);

  if (isCompact) return { left: 'none', right: 'none' };

  return {
    left: navColumn ? 'inline' : 'overlay',
    right: contextColumn ? 'inline' : 'overlay',
  };
}
