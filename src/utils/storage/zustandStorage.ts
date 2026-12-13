import type { StateStorage } from 'zustand/middleware';
import { getString, remove, setString } from '../localStore';

/**
 * Адаптер `zustand/persist` над общим слоем хранения.
 *
 * Сторы (`useLibraryStore`, `usePipelineStore`, `useApiStatsStore`) получают его
 * как `storage: createJSONStorage(() => zustandStorage)` и автоматически
 * переезжают на IndexedDB — без правок логики сторов. Чтение синхронное (из
 * in-memory кэша), запись — отложенная (драйвер за кэшем).
 *
 * ВАЖНО: модуль должен импортироваться после `initStorage()` (см. `boot.ts`),
 * иначе первая гидратация стора прочитает ещё не наполненный кэш.
 */
export const zustandStorage: StateStorage = {
  getItem: name => getString(name),
  setItem: (name, value) => {
    setString(name, value);
  },
  removeItem: name => {
    remove(name);
  },
};
