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
 * Реестр разделов приложения. В шапке из него показываются только книжные
 * вкладки (`bookTabs()`), глобальные «Книги» и «Настройки» — отдельными
 * кнопками, а «Для опытных» — внутри «Настроек».
 *
 * Кодовые имена вкладок (`workspace`, `projects`, `bible`, `analytics`,
 * `settings`, `details`) и `data-testid="app-tab-…"` остались прежними — это
 * контракты сессии, палитры команд и e2e.
 */
export const TABS: TabDef[] = [
  { id: 'workspace', label: 'Текст', icon: WRITING },
  { id: 'projects', label: 'Книги', icon: LIBRARY },
  { id: 'bible', label: 'Мир', icon: BIBLE },
  { id: 'analytics', label: 'Разбор', icon: ANALYTICS },
  { id: 'settings', label: 'Настройки', icon: SETTINGS },
  { id: 'details', label: 'Для опытных', icon: DETAILS },
];

/**
 * Разделы открытой книги — единственные вкладки в центре шапки. Глобальные
 * «Книги» и «Настройки» стоят по краям и читаются как выход из книги, а
 * «Для опытных» живёт внутри настроек.
 */
export function bookTabs(): TabDef[] {
  return TABS.filter(tab => tab.id === 'workspace' || tab.id === 'bible' || tab.id === 'analytics');
}

/**
 * Разделы с учётом сложности интерфейса. «Для опытных» — только в расширенном
 * режиме; остальные разделы остаются на месте (ИИ-содержимое внутри них
 * фильтруется по подключению ИИ).
 */
export function visibleTabs(options: { showExpert?: boolean } = {}): TabDef[] {
  const { showExpert = true } = options;
  return TABS.filter(tab => showExpert || tab.id !== 'details');
}

/** Доступен ли раздел с учётом сложности интерфейса. */
export function isTabVisible(tab: AppTab, options: { showExpert?: boolean } = {}): boolean {
  return visibleTabs(options).some(item => item.id === tab);
}
