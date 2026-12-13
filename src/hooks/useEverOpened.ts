import { useEffect, useState } from "react";

/**
 * Возвращает true после первого открытия.
 * Позволяет монтировать тяжёлые модалки лениво (чанк грузится только когда
 * пользователь реально открыл окно), но оставлять их в дереве дальше —
 * чтобы не терять анимации закрытия Radix.
 */
export function useEverOpened(isOpen: boolean): boolean {
  const [everOpened, setEverOpened] = useState(isOpen);

  useEffect(() => {
    if (isOpen) setEverOpened(true);
  }, [isOpen]);

  return everOpened;
}
