import type { LucideIcon } from 'lucide-react';
import {
  ANALYTICS,
  BIBLE,
  DETAILS,
  LIBRARY,
  SETTINGS,
  WRITING,
} from '../icons/semantics';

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
  { id: 'analytics', label: 'Аналитика', icon: ANALYTICS },
  { id: 'details', label: 'Детали', icon: DETAILS },
  { id: 'settings', label: 'Настройки', icon: SETTINGS },
];

/**
 * Все разделы всегда доступны: деления на «Простой / Экспертный» больше нет,
 * поэтому фильтровать нечего. Функция остаётся именованной точкой входа, чтобы
 * шапка, мобильный лист и палитра команд читали один реестр.
 */
export function visibleTabs(): TabDef[] {
  return TABS;
}

/** Доступен ли раздел: любой из реестра. */
export function isTabVisible(tab: AppTab): boolean {
  return TABS.some(item => item.id === tab);
}
