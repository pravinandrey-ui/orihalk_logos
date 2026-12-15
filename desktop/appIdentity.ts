/**
 * Идентичность настольного приложения в ОС.
 *
 * `APP_ID` совпадает с `appId` из `electron-builder.yml`: NSIS создаёт ярлыки с
 * этим AppUserModelId, а main-процесс обязан выставить тот же id, иначе Windows
 * не связывает окно с ярлыком и показывает второй значок на панели задач.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';

export const APP_ID = 'dev.pravinandrey.orichalclogos';
export const PRODUCT_NAME = 'Орихалк Логос';
export const WINDOW_TITLE = PRODUCT_NAME;

export interface WindowIconContext {
  isPackaged: boolean;
  platform: NodeJS.Platform;
  resourcesPath: string;
  appPath: string;
  exists?: (file: string) => boolean;
}

/** Имя файла иконки окна для платформы. */
export function windowIconFile(platform: NodeJS.Platform): string {
  if (platform === 'win32') return 'icon.ico';
  if (platform === 'darwin') return 'icon.icns';
  return 'icon-512.png';
}

/**
 * Путь к иконке окна.
 *
 * В упакованной сборке electron-builder кладёт нативные файлы в
 * `Resources/icons/` (`extraResources`), в разработке они лежат в `public/`.
 * Если файла нет (неполная сборка), возвращаем `undefined` — окно откроется
 * со штатной иконкой Electron, но запуск не упадёт.
 */
export function resolveWindowIconPath(context: WindowIconContext): string | undefined {
  const exists = context.exists ?? existsSync;
  const file = windowIconFile(context.platform);
  const candidates = context.isPackaged
    ? [path.join(context.resourcesPath, 'icons', file)]
    : [
        path.join(context.appPath, 'public', file),
        path.join(context.resourcesPath, 'icons', file),
      ];
  return candidates.find(candidate => exists(candidate));
}
