import type { LucideIcon } from 'lucide-react';
import {
  ANALYTICS,
  BIBLE,
  DETAILS,
  LIBRARY,
  SETTINGS,
  WRITING,
} from '../icons/semantics';
import type { UiMode } from '../../utils/uiMode';

/**
 * Разделы приложения. Один список на шапку, палитру команд и deep-link'и.
 *
 * Вынесен из `AppHeaderTabs.tsx`: компонентный файл экспортирует только
 * компоненты и типы (`react-refresh/only-export-components`), а сам реестр
 * нужен палитре команд — она обязана показывать ровно те же разделы.
 */
export type AppTab = 'workspace' | 'bible' | 'analytics' | 'projects' | 'details' | 'settings';

export interface TabDef {
  id: AppTab;
  label: string;
  icon: LucideIcon;
  /**
   * Раздел содержит тонкости (Промпт-мастерская, свои агенты, температура,
   * maxTokens, переопределения системных промптов) — в простом режиме он скрыт.
   * Здесь же единственный реестр «что скрыто»: шапка, мобильный лист «Ещё» и
   * палитра команд фильтруют одним `visibleTabs(mode)`.
   */
  expertOnly?: boolean;
}

/**
 * Шесть вкладок. На узком десктопе ряд прокручивается по горизонтали, на
 * мобиле — отдельная полоса под шапкой; правый кластер кнопок при этом не
 * сжимается.
 *
 * «Настройки» — общий раздел приложения (интерфейс, журнал ошибок, сервисные
 * входы), поэтому он в шапке, а не внутри «Деталей».
 *
 * «Книги» (бывшие «Проекты») — список книг и рассказов: страница называется «Мои
 * книги и рассказы», бренд-кнопка ведёт «К списку книг». Кодовое имя вкладки
 * (`projects`) и `data-testid="app-tab-projects"` остались — это контракты e2e и
 * deep-link'ов.
 */
export const TABS: TabDef[] = [
  { id: 'workspace', label: 'Написание', icon: WRITING },
  { id: 'projects', label: 'Книги', icon: LIBRARY },
  { id: 'bible', label: 'Библия мира', icon: BIBLE },
  { id: 'analytics', label: 'Аналитика', icon: ANALYTICS, expertOnly: true },
  { id: 'details', label: 'Детали', icon: DETAILS, expertOnly: true },
  { id: 'settings', label: 'Настройки', icon: SETTINGS },
];

/**
 * Разделы, доступные в текущем режиме интерфейса: единственная точка фильтрации
 * для шапки, мобильного листа «Ещё» и палитры команд.
 */
export function visibleTabs(mode: UiMode): TabDef[] {
  return mode === 'expert' ? TABS : TABS.filter(tab => !tab.expertOnly);
}

/** Доступен ли раздел в этом режиме (навигация не должна вести в скрытое). */
export function isTabVisible(tab: AppTab, mode: UiMode): boolean {
  return visibleTabs(mode).some(item => item.id === tab);
}
