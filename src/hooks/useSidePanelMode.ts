import { useMediaQuery } from './useMediaQuery';
import { useUiDensity } from './useUiDensity';

/**
 * Слот общей левой панели: встроенная колонка, выдвижной лист или никак.
 *
 * `none` — панель не рисуется вовсе: на телефоне её место занимает нижняя
 * вкладка и лист (`MobilePanels`).
 */
type SidePanelSlot = 'inline' | 'overlay' | 'none';

interface SidePanelMode {
  sidebar: SidePanelSlot;
}

/** Ширина, на которой общая панель встаёт колонкой: 344px должны не съедать редактор. */
const SIDEBAR_COLUMN_MEDIA_QUERY = '(min-width: 1280px)';

/**
 * Раскладка боковой панели рабочей зоны — **один** источник правды о ширине.
 *
 * Раньше было два независимых слота: дерево глав слева и контекст справа.
 * Теперь оба раздела живут в одной панели («Главы» — первый раздел), поэтому и
 * слот один. Компактная плотность — осознанный выбор пользователя, поэтому она
 * сильнее ширины окна.
 */
export function useSidePanelMode(): SidePanelMode {
  const { isCompact } = useUiDensity();
  const column = useMediaQuery(SIDEBAR_COLUMN_MEDIA_QUERY);

  if (isCompact) return { sidebar: 'none' };
  return { sidebar: column ? 'inline' : 'overlay' };
}
