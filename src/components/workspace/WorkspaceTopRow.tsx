import React from 'react';
import { ActionBar, type ActionBarProps } from './ActionBar';

/**
 * Верхняя строка рабочей зоны.
 *
 * Раньше она поднималась порталом в отдельный full-width слот над колонками.
 * Из-за этого под `AppHeader` появлялись две горизонтальные полосы, а колонки
 * начинались только под второй. Теперь строка — обычный header редакторской
 * колонки: её высота 48px совпадает с заголовками дерева и правой панели, а
 * нижняя граница — одна на весь ряд.
 */
export const WorkspaceTopRow: React.FC<ActionBarProps> = props => <ActionBar {...props} />;
