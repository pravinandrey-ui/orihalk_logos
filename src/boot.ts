import type { ComponentType } from 'react';
// Явный `/index`: рядом лежит одноимённый файл `utils/storage.ts` (фасад книг).
import { initStorage } from './utils/storage/index';
import { applyBootTheme } from './utils/theme';
import { applyBootDensity } from './utils/uiDensity';
import { applyBootUiMode } from './utils/uiMode';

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
  // 1. Тема, плотность и режим интерфейса — до первого рендера: заставка не
  //    мигает светлым, телефон не показывает кадр десктопной раскладки, а
  //    простой режим не успевает моргнуть экспертной шапкой.
  applyBootTheme();
  applyBootDensity();
  applyBootUiMode();

  // 2. Выбор драйвера (IDB → localStorage → память), перенос записей и
  //    гидратация кэша.
  const result = await initStorage();

  // 3. Индекс книг достраивается из гидрированного кэша: карточки списка больше
  //    не читают документы книг, поэтому производные признаки нужны в индексе.
  const { backfillBookIndex } = await import('./utils/storage');
  backfillBookIndex();

  // 4. Только теперь — приложение и сторы.
  const { default: App } = await import('./App');

  return { App, driverId: result.driverId };
}
