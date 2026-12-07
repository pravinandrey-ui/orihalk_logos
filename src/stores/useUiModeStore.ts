import { create } from 'zustand';
import { applyUiMode, readStoredUiMode, writeUiMode, type UiMode } from '../utils/uiMode';

interface UiModeState {
  mode: UiMode;
  setMode: (mode: UiMode) => void;
}

/**
 * Режим интерфейса — привычка **устройства**, а не данные книги: ключ `uiMode`
 * в `KEEP_AS_IS_KEYS` и `NEVER_BACKUP`.
 *
 * Модуль импортируется после `initStorage()` (см. `boot.ts`), поэтому режим
 * читается из гидрированного кэша; до гидратации атрибут ставит
 * `applyBootUiMode()`.
 */
const initialMode = readStoredUiMode();

export const useUiModeStore = create<UiModeState>(set => ({
  mode: initialMode,

  setMode: mode => {
    writeUiMode(mode);
    // Применяем сразу: ждать эффекта хука незачем.
    applyUiMode(mode);
    set({ mode });
  },
}));
