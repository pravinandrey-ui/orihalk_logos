import { afterEach, beforeEach } from 'vitest';
// Явный `/index`: `utils/storage.ts` — фасад книг, слой хранения живёт рядом.
import { flushStorage } from '../utils/storage/index';
import { resetStores } from './helpers/stores';
import { resetFactoryIds } from './factories';

/**
 * Setup для тестов, которые трогают состояние (сторы, хранилище, миграции).
 *
 * Базовый `src/test/setup.ts` остаётся единственным местом гигиены глобалов
 * (`unstubAllGlobals` + `restoreAllMocks` + `useRealTimers`): второй
 * `vitest.setup.ts` в корне был бы вторым путём для одного факта.
 *
 * Подключается только проектом `unit-stateful` (`vitest.config.ts`): импорт
 * сторов тянет граф всего приложения, и чистым парсерам он не нужен.
 */
beforeEach(async () => {
  resetFactoryIds();
  await resetStores();
});

afterEach(async () => {
  // Дождаться отложенной записи: иначе debounce-таймер кэша доживёт до
  // следующего кейса и запишет «чужие» данные в чужое хранилище.
  await flushStorage();
});
