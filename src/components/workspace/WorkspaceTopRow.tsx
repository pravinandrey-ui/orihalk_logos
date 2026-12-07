import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ActionBar, type ActionBarProps } from './ActionBar';
import { WORKSPACE_TOP_SLOT_ID } from './workspaceChrome';

/**
 * Верхняя строка рабочей зоны на всю ширину окна.
 *
 * Раскладкой владеет `Index` (три колонки), а состояние пайплайна и прогона живёт
 * в `WritingWorkspace`. Поднимать хуки в страницу нельзя: второй экземпляр
 * `useContinuousGeneration` означал бы второй прогон. Поэтому строка поднимается
 * **порталом** в слот страницы — тот же приём, что уже работает у полосы прогона
 * (`RunSurfaces` → `#workspace-dock-slot`).
 *
 * Слота нет (zen-режим, не рабочая зона) — рисуем на месте, как раньше: zen
 * остаётся zen.
 *
 * Один кадр без строки. Слот ищется в эффекте после монтирования (портал в узел,
 * созданный позже, не виден), поэтому до первого эффекта компонент не рисует
 * ничего. Прыжка раскладки нет: `Index` держит слот фиксированной высоты 48px —
 * линия рабочей зоны на месте ещё до того, как в неё встанет содержимое.
 */
export const WorkspaceTopRow: React.FC<ActionBarProps> = props => {
  // `undefined` — слот ещё не искали; `null` — слота нет (рисуем на месте).
  const [slot, setSlot] = useState<HTMLElement | null | undefined>(undefined);

  useEffect(() => {
    setSlot(document.getElementById(WORKSPACE_TOP_SLOT_ID));
  }, []);

  if (slot === undefined) return null;
  const bar = <ActionBar {...props} />;
  return slot ? createPortal(bar, slot) : bar;
};
