import { useCallback, useState } from 'react';
import { getCollapsedSections, setSectionCollapsed } from '../utils/uiPrefs';

/** Контракт `CollapsibleSection`: управляемое раскрытие секции. */
interface SectionCollapse {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Сворачиваемая секция правой панели с памятью на устройстве.
 *
 * `id` — стабильное имя секции (`summary`, `ideas`, `bridge`, `finale`,
 * `brief`, `style`, `bible-characters`, `bible-locations`), а не пара «книга + глава»:
 * свёрнутость — привычка чтения, а не свойство главы (в отличие от «Плана и
 * ориентиров», который помнится на главу отдельно).
 *
 * `defaultOpen` передаётся дефолтом параметра на месте вызова: во вкладке
 * «Глава» все секции передают `false` (вкладка открывается списком строк), а
 * вкладка «Библия» продолжает жить на дефолтном `true`. Явный выбор
 * пользователя старше нового дефолта — ключ `contextSections` не сбрасываем.
 */
export function useSectionCollapse(id: string, defaultOpen = true): SectionCollapse {
  const [open, setOpen] = useState(() => {
    const collapsed = getCollapsedSections()[id];
    return collapsed === undefined ? defaultOpen : !collapsed;
  });

  const onOpenChange = useCallback(
    (next: boolean) => {
      setOpen(next);
      setSectionCollapsed(id, !next);
    },
    [id]
  );

  return { open, onOpenChange };
}
