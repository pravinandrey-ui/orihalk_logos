/**
 * Библиотека отдельным артефактом: оверлей (жанры и манеры), его выгрузка,
 * чтение и слияние.
 *
 * Почему отдельный модуль: у оверлея свой конверт (`library-overlay`), свой
 * способ применения (`applyOverlay` пишет в историю отмены) и своё правило
 * слияния при переносе на другую машину. Импорт книг к этому отношения не имеет,
 * поэтому «Библиотека» живёт по своему шву, а не в общем файле переноса.
 *
 * Каталога авторов больше нет: в оверлее переносятся только жанры и манеры
 * (пресеты). Author-ключи старого файла молча отбрасываются — как и при чтении
 * сохранения устройства.
 */
import type { LibraryOverlay } from './catalogOverlay';
import {
  LEGACY_LIBRARY_OVERLAY_FORMAT,
  LIBRARY_OVERLAY_FORMAT,
  LIBRARY_OVERLAY_VERSION,
  isBackupFormat,
  isSupportedBackupVersion,
} from './backupFormats';
import { countLabel } from './pluralize';
import { useLibraryStore } from '../stores/useLibraryStore';
import type { LibraryOverlayBackup, TransferResult } from './workspaceTransfer';

/**
 * Оставляет в оверлее только известные поля: файл мог быть собран другой
 * версией, а `applyOverlay` не должен получать `undefined` вместо списков.
 */
/** Строки без пустых: битый элемент списка не должен доехать до UI. */
function cleanStrings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : [];
}

export function sanitizeOverlay(overlay: LibraryOverlay): LibraryOverlay {
  const genreDetails =
    overlay.genreDetails && typeof overlay.genreDetails === 'object'
      ? Object.fromEntries(
          Object.entries(overlay.genreDetails).filter(
            ([key, value]) =>
              key.trim().length > 0 &&
              !!value &&
              typeof value === 'object' &&
              !Array.isArray(value)
          )
        )
      : {};
  return {
    customGenres: cleanStrings(overlay.customGenres),
    hiddenGenres: cleanStrings(overlay.hiddenGenres),
    popularGenres: Array.isArray(overlay.popularGenres) ? cleanStrings(overlay.popularGenres) : null,
    // Манера без id/имени ломает список и применение — такие записи отбрасываем.
    stylePresets: Array.isArray(overlay.stylePresets)
      ? overlay.stylePresets.filter(
          preset =>
            !!preset &&
            typeof preset === 'object' &&
            typeof preset.id === 'string' &&
            typeof preset.name === 'string'
        )
      : [],
    genreDetails,
  };
}

/** Версионированный конверт оверлея Библиотеки (`library-overlay`). */
export function isLibraryOverlayBackup(value: unknown): value is LibraryOverlayBackup {
  if (!value || typeof value !== 'object') return false;
  const raw = value as { format?: unknown; version?: unknown; library?: unknown };
  // Версия необязательна для старых файлов, но будущую/нечисловую не принимаем.
  const versionOk =
    raw.version === undefined ||
    isSupportedBackupVersion(raw.version, LIBRARY_OVERLAY_VERSION);
  return (
    isBackupFormat(raw.format, LIBRARY_OVERLAY_FORMAT, LEGACY_LIBRARY_OVERLAY_FORMAT) &&
    versionOk &&
    !!raw.library &&
    typeof raw.library === 'object'
  );
}

/** Собирает JSON оверлея Библиотеки — без книг, пайплайнов и настроек. */
export function exportLibraryOverlayJson(): string {
  const backup: LibraryOverlayBackup = {
    format: LIBRARY_OVERLAY_FORMAT,
    version: LIBRARY_OVERLAY_VERSION,
    exportedAt: Date.now(),
    library: useLibraryStore.getState().overlay,
  };
  return JSON.stringify(backup, null, 2);
}

/**
 * Слияние оверлеев: списки скрытий/своих жанров объединяются, манеры
 * добавляются по id, обогащение жанров накладывается сверху. Так перенос
 * Библиотеки на другую машину не затирает то, что там уже настроено.
 */
function mergeOverlays(base: LibraryOverlay, incoming: LibraryOverlay): LibraryOverlay {
  const stylePresets = [...base.stylePresets];
  const presetIds = new Set(stylePresets.map(preset => preset.id));
  for (const preset of incoming.stylePresets) {
    if (!presetIds.has(preset.id)) stylePresets.push(preset);
  }

  return {
    customGenres: Array.from(new Set([...base.customGenres, ...incoming.customGenres])),
    hiddenGenres: Array.from(new Set([...base.hiddenGenres, ...incoming.hiddenGenres])),
    popularGenres: incoming.popularGenres ?? base.popularGenres,
    stylePresets,
    genreDetails: { ...base.genreDetails, ...incoming.genreDetails },
  };
}

/**
 * Достаёт оверлей из конверта. Принимает и «сырой» оверлей без конверта —
 * удобно, когда файл правили руками.
 */
export function readLibraryOverlayJson(value: unknown): LibraryOverlay | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (isLibraryOverlayBackup(value)) return sanitizeOverlay(value.library);
  if (raw.library && typeof raw.library === 'object') {
    return sanitizeOverlay(raw.library as LibraryOverlay);
  }
  if ('customGenres' in raw || 'stylePresets' in raw || 'genreDetails' in raw) {
    return sanitizeOverlay(raw as unknown as LibraryOverlay);
  }
  return null;
}

/** Импортирует оверлей Библиотеки: `replace` (по умолчанию) или `merge` с текущим. */
export function importLibraryOverlayJson(
  jsonStr: string,
  options: { mode?: 'replace' | 'merge' } = {}
): TransferResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    return { success: false, error: 'Не удалось разобрать JSON' };
  }

  const overlay = readLibraryOverlayJson(parsed);
  if (!overlay) return { success: false, error: 'Файл не похож на Библиотеку (оверлей)' };

  const store = useLibraryStore.getState();
  store.applyOverlay(options.mode === 'merge' ? mergeOverlays(store.overlay, overlay) : overlay);

  return {
    success: true,
    summary: `Библиотека: ${countLabel(overlay.stylePresets.length, [
      'своя манера',
      'своих манеры',
      'своих манер',
    ])}, своих жанров — ${overlay.customGenres.length}`,
  };
}
