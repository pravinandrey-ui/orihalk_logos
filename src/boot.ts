import type { ComponentType } from 'react';
// Явный `/index`: рядом лежит одноимённый файл `utils/storage.ts` (фасад книг).
import { initStorage } from './utils/storage/index';
import { applyBootTheme } from './utils/theme';
import { applyBootInterfaceScale } from './utils/interfaceScale';
import { applyBootDensity } from './utils/uiDensity';
import { applyEditorTypography } from './utils/uiPrefs';

/**
 * Порядок загрузки приложения.
 *
 * Хранилище гидрируется **до** импорта `App` и сторов: их модульные
 * инициализаторы читают состояние синхронно из in-memory кэша, поэтому кэш
 * обязан быть наполнен раньше (включая первый перенос записей из localStorage).
 * Пока это происходит, на экране загрузочный экран (`BootSplash`), а не белое
 * поле.
 */
interface BootResult {
  App: ComponentType;
  driverId: string;
}

export async function bootApp(): Promise<BootResult> {
  // 1. Тема и плотность — до первого рендера: заставка не мигает светлым,
  //    телефон не показывает кадр десктопной раскладки.
  applyBootTheme();
  applyBootInterfaceScale();
  applyBootDensity();

  // 2. Выбор драйвера (IDB → localStorage → память), перенос записей и
  //    гидратация кэша.
  const result = await initStorage();

  // 2a. Типографика рукописи читается из уже гидрированного хранилища: до
  //     `initStorage()` настройка устройства ещё лежала в IndexedDB, а не в кэше.
  applyEditorTypography();

  // 3. Индекс книг достраивается из гидрированного кэша: карточки списка больше
  //    не читают документы книг, поэтому производные признаки нужны в индексе.
  const { backfillBookIndex } = await import('./utils/storage');
  backfillBookIndex();

  // 3a. Импортированные до появления `chapterCount` книги получают границу
  // загруженных глав один раз: без неё новые главы могли прятаться за старым
  // fallback «текущее число глав».
  const { backfillImportChapterCounts } = await import('./utils/bookImport/backfill');
  backfillImportChapterCounts();

  // 4. Только теперь — приложение и сторы.
  const { default: App } = await import('./App');

  return { App, driverId: result.driverId };
}
