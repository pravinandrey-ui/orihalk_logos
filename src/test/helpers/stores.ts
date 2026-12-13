// Явный `/index`: рядом лежит одноимённый файл `storage.ts` (фасад книг), и
// «../../utils/storage» разрешился бы в него самого.
import { resetStorage } from '../../utils/storage/index';

/**
 * Сброс состояния между кейсами: сторы Zustand — модульные синглтоны, и один
 * кейс иначе «протекает» в следующий (критично для `storageMigrations` и
 * `workspaceTransfer`, где проверяются ровно переходы состояний хранилища).
 *
 * `resetStorage()` уже чистит in-memory кэш, очередь записи и таймер
 * (`detachDriver`), поэтому сбрасывать хранилище отдельно не нужно.
 *
 * Сторы импортируются динамически: их модульный инициализатор читает хранилище
 * и подписывается на его статус, и платить за это должен только тот прогон, где
 * сброс действительно нужен (проект `unit-stateful`, см. `vitest.config.ts`).
 */
export async function resetStores(): Promise<void> {
  resetStorage();
  const [{ useBookStore }, { useSettingsStore }, { useLibraryStore }] = await Promise.all([
    import('../../stores/useBookStore'),
    import('../../stores/useSettingsStore'),
    import('../../stores/useLibraryStore'),
  ]);

  // `true` — заменить состояние целиком, вместе с экшенами из initial:
  // это и есть «сброс к дефолту» без ручного перечисления полей сторов.
  useBookStore.setState(useBookStore.getInitialState(), true);
  useSettingsStore.setState(useSettingsStore.getInitialState(), true);
  useLibraryStore.setState(useLibraryStore.getInitialState(), true);
}
