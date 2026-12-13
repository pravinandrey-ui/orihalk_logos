import { create } from 'zustand';
import {
  applyUiDensity,
  readCompactMatches,
  readStoredDensity,
  resolveDensity,
  writeDensityPreference,
  type DensityPreference,
} from '../utils/uiDensity';

interface UiDensityState {
  /** `auto` — следует ширине экрана; `full` / `compact` — выбор пользователя. */
  preference: DensityPreference;
  setPreference: (preference: DensityPreference) => void;
}

/**
 * Предпочтение плотности — привычка **устройства**, а не данные книги: ключ
 * `uiDensity` в `KEEP_AS_IS_KEYS` и `NEVER_BACKUP`.
 *
 * Модуль импортируется после `initStorage()` (см. `boot.ts`), поэтому
 * предпочтение читается из гидрированного кэша; до гидратации раскладку ставит
 * `applyBootDensity()`.
 */
const initialPreference = readStoredDensity();

export const useUiDensityStore = create<UiDensityState>(set => ({
  preference: initialPreference,

  setPreference: preference => {
    writeDensityPreference(preference);
    // Применяем сразу: ждать эффекта хука незачем, ширина уже известна.
    applyUiDensity(resolveDensity(preference, readCompactMatches()));
    set({ preference });
  },
}));
