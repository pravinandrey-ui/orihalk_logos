/**
 * Состояние суточной копии пространства в папке автора.
 *
 * Зеркало рукописи пишет по файлу на книгу и живёт своей очередью
 * (`storage/mirrorQueue`); здесь другой слой — **весь** конверт пространства
 * раз в сутки. Поэтому и хук отдельный: у него нет ни throttle, ни событий на
 * каждую правку, зато есть «сегодня уже снимали?» и список копий для
 * восстановления.
 *
 * Папку автор выбирает (и перевыбирает без «Отключить») в «Книгах» →
 * «Сохранение и копии» (`useMirrorStatus`); вторая точка выбора папки была бы
 * вторым ответом на вопрос «куда писать».
 *
 * **Артефакт остаётся браузерным.** Хук работает только с `FileSystemDirectory-
 * Handle` из `showDirectoryPicker`: на десктопе системный диалог папку выберет,
 * но запись суточного конверта в неё ещё не подключена (это отдельная подпапка в
 * командах `mirror.rs`). Поэтому карточка на десктопе честно выключает тумблер с
 * причиной (`utils/storage/workspaceCopyLabels.ts`), а хук не притворяется, что
 * умеет больше: второго канала записи пространства нет.
 */
import { useCallback, useEffect, useState } from 'react';
import { getBoolPref, setBoolPref } from '../utils/uiPrefs';
import { STORAGE_KEYS } from '../utils/storageKeys';
import { getString } from '../utils/localStore';
import { reportError } from '../utils/errorReporter';
import {
  detectMirrorSupport,
  ensurePermission,
  getDirectoryHandle,
  openFolderRoot,
  queryFolderPermission,
  type MirrorDirHandle,
  type MirrorSupport,
  type PermissionSnapshot,
} from '../utils/storage/mirrorIndex';
import type {
  WorkspaceCopyKind,
  WorkspaceCopyStatus,
} from '../utils/storage/workspaceCopyLabels';
import {
  WORKSPACE_COPIES_KEEP,
  listWorkspaceCopies,
  readWorkspaceCopy,
  workspaceCopyName,
  writeWorkspaceCopy,
  type WorkspaceCopyInfo,
} from '../utils/workspaceCopies';
import { exportWorkspaceJson, importWorkspaceJson, type TransferResult } from '../utils/workspaceTransfer';
import {
  libraryFingerprint,
  markWorkspaceCopy,
  upToDateWorkspaceCopy,
} from '../utils/workspaceCopyMarker';

/**
 * Состояние и его вид объявлены рядом с текстами (`workspaceCopyLabels`): у
 * карточки один источник правды и на слова, и на ветки. Здесь они только
 * переэкспортируются, чтобы импорт оставался привычным.
 */
export type { WorkspaceCopyKind, WorkspaceCopyStatus };

const INITIAL_STATUS: WorkspaceCopyStatus = { kind: 'idle', at: null, error: null };

interface WorkspaceCopyWithView {
  enabled: boolean;
  folderLabel: string | null;
  status: WorkspaceCopyStatus;
  copies: WorkspaceCopyInfo[];
  /** Сколько копий держим — для строки «3 из 7». */
  keep: number;
  /** Браузер умеет выбирать папку на диске. */
  supported: boolean;
  /** Возможности окружения целиком: по ним карточка выбирает причину. */
  support: MirrorSupport;
  toggle: (next: boolean) => void;
  saveNow: () => Promise<void>;
  refresh: () => Promise<void>;
  restore: (name: string) => Promise<TransferResult>;
}

/** Разрешение дано? `prompt` требует жеста — просим это в «Сохранности» книг. */
function isWritable(permission: PermissionSnapshot): boolean {
  return permission === 'granted' || permission === 'unknown';
}

/**
 * Корень записи в папке автора (`Орихалк Логос`). `null` — папки нет или браузер
 * ещё не получил разрешение.
 */
async function resolveFolder(): Promise<{
  root: MirrorDirHandle | null;
  permission: PermissionSnapshot;
}> {
  const handle = await getDirectoryHandle();
  if (!handle) return { root: null, permission: 'unknown' };
  const permission = await queryFolderPermission(handle);
  if (!isWritable(permission)) return { root: null, permission };
  return { root: await openFolderRoot(handle), permission };
}

/**
 * Снять суточную копию: только конверт пространства и запись в папку.
 * Настройки и предпочтения — часть пространства; журнал вызовов API в суточную
 * копию не кладём: он тяжёлый и живёт ради статистики расходов.
 *
 * Суточная копия компактная и без полных историй версий: это страховка рукописи,
 * а не архив правок. Актуальный текст и последний срез главы в ней есть; старые
 * версии остаются в записях `snapshots` приложения и уезжают в ручной бэкап
 * (`exportWorkspaceJson` без `histories: false`).
 */
async function writeDailyCopy(root: MirrorDirHandle): Promise<WorkspaceCopyInfo> {
  const fingerprint = libraryFingerprint();
  const json = await exportWorkspaceJson({
    extras: { settings: true, preferences: true },
    histories: false,
    compact: true,
  });
  const manifest = (JSON.parse(json) as {
    manifest?: { missingBooks?: Array<{ title?: string }> };
  }).manifest;
  const missing = manifest?.missingBooks ?? [];
  if (missing.length > 0) {
    const names = missing.map(item => item.title || 'без названия').slice(0, 3).join(', ');
    throw new Error(
      `Суточная копия не создана: не удалось прочитать книг — ${missing.length} (${names}${missing.length > 3 ? '…' : ''})`
    );
  }
  const copy = await writeWorkspaceCopy(root, json);
  markWorkspaceCopy(copy.name, fingerprint);
  return copy;
}

/** Один экспорт на старте: два авто-вызова не должны писать один и тот же файл. */
let copyInFlight: Promise<WorkspaceCopyInfo> | null = null;

function writeDailyCopyOnce(root: MirrorDirHandle): Promise<WorkspaceCopyInfo> {
  if (!copyInFlight) {
    copyInFlight = writeDailyCopy(root).finally(() => {
      copyInFlight = null;
    });
  }
  return copyInFlight;
}

export function useWorkspaceCopies(): WorkspaceCopyWithView {
  const [enabled, setEnabled] = useState(() => getBoolPref(STORAGE_KEYS.workspaceCopy, true));
  const [folderLabel, setFolderLabel] = useState<string | null>(() =>
    getString(STORAGE_KEYS.mirrorFolderLabel)
  );
  const [status, setStatus] = useState<WorkspaceCopyStatus>(INITIAL_STATUS);
  const [copies, setCopies] = useState<WorkspaceCopyInfo[]>([]);
  const [support] = useState<MirrorSupport>(() => detectMirrorSupport());

  /**
   * Записать суточную копию (или перезаписать сегодняшнюю).
   *
   * Авто-путь (`skipUnchanged`) не делает тяжёлый экспорт, если отпечаток
   * библиотеки совпадает с отметкой на существующем файле. Кнопка «Скопировать
   * сейчас» и тумблер идут без этого условия — там повтор по требованию автора.
   */
  const save = useCallback(
    async (
      root?: MirrorDirHandle,
      options: { skipUnchanged?: boolean; knownCopies?: WorkspaceCopyInfo[] } = {}
    ) => {
      const folder = root ?? (await resolveFolder()).root;
      if (!folder) {
        setStatus({ kind: 'no-folder', at: null, error: null });
        return;
      }
      const list = options.knownCopies ?? (await listWorkspaceCopies(folder));
      if (options.skipUnchanged) {
        const current = upToDateWorkspaceCopy(list);
        if (current) {
          setCopies(list);
          setStatus({ kind: 'saved', at: current.at, error: null });
          return;
        }
      }
      setStatus(current => ({ ...current, kind: 'saving', error: null }));
      try {
        const copy = options.skipUnchanged
          ? await writeDailyCopyOnce(folder)
          : await writeDailyCopy(folder);
        setCopies(await listWorkspaceCopies(folder));
        setStatus({ kind: 'saved', at: copy.at, error: null });
      } catch (error) {
        const appError = reportError(error, 'storage:workspace-copy-save', { silent: true });
        setStatus({ kind: 'error', at: null, error: appError.userMessage });
      }
    },
    []
  );

  /**
   * Свежий снимок папки. Копия снимается сама, если сегодняшней ещё нет:
   * «раз в сутки» проверяется по фактическому содержимому папки, а не по
   * отметке в localStorage — папка и есть правда.
   */
  const refresh = useCallback(async () => {
    if (!detectMirrorSupport().directoryPicker) {
      setStatus({ kind: 'unsupported', at: null, error: null });
      return;
    }
    const { root, permission } = await resolveFolder();
    if (!root) {
      setStatus({
        kind: permission === 'prompt' || permission === 'denied' ? 'no-permission' : 'no-folder',
        at: null,
        error: null,
      });
      return;
    }

    const list = await listWorkspaceCopies(root);
    setCopies(list);
    const today = workspaceCopyName(Date.now());
    const fresh = list.find(copy => copy.name === today);
    setStatus(
      fresh ? { kind: 'saved', at: fresh.at, error: null } : { kind: 'idle', at: null, error: null }
    );

    if (!fresh && getBoolPref(STORAGE_KEYS.workspaceCopy, true)) {
      await save(root, { skipUnchanged: true, knownCopies: list });
    }
  }, [save]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const toggle = useCallback(
    (next: boolean) => {
      setBoolPref(STORAGE_KEYS.workspaceCopy, next);
      setEnabled(next);
      // Включили — снимаем копию сразу, не откладывая до следующего дня.
      if (next) void save();
    },
    [save]
  );

  const saveNow = useCallback(async () => {
    // Кнопка — это жест: разрешение на папку можно вернуть только здесь.
    const handle = await getDirectoryHandle();
    if (handle && !isWritable(await queryFolderPermission(handle))) {
      await ensurePermission(handle);
    }
    setFolderLabel(getString(STORAGE_KEYS.mirrorFolderLabel));
    await save();
  }, [save]);

  const restore = useCallback(async (name: string): Promise<TransferResult> => {
    const folder = await resolveFolder();
    const root = folder.root;
    if (!root) {
      return {
        success: false,
        error: 'Папка недоступна: выберите её в «Книгах» → «Сохранение и копии»',
      };
    }
    const text = await readWorkspaceCopy(root, name);
    if (!text) return { success: false, error: 'Не удалось прочитать копию из папки' };
    return importWorkspaceJson(text);
  }, []);

  return {
    enabled,
    folderLabel,
    status,
    copies,
    keep: WORKSPACE_COPIES_KEEP,
    supported: support.directoryPicker,
    support,
    toggle,
    saveNow,
    refresh,
    restore,
  };
}

/** Проверка «сегодняшней копии» выполняется один раз за загрузку страницы. */
let dailyChecked = false;

/**
 * Страховка на старте: если за сегодня копии нет, снимаем её сама — но только
 * когда библиотека менялась с последней копии (`workspaceCopyMarker`).
 *
 * Проверка живёт вне карточки настроек: автор может ни разу их не открыть, а
 * копия всё равно должна появиться. Наличие файла по-прежнему читается из папки;
 * локальная отметка лишь убирает повторный тяжёлый экспорт неизменной библиотеки.
 */
async function ensureDailyWorkspaceCopy(): Promise<void> {
  if (dailyChecked) return;
  if (!detectMirrorSupport().directoryPicker) {
    dailyChecked = true;
    return;
  }
  if (!getBoolPref(STORAGE_KEYS.workspaceCopy, true)) {
    dailyChecked = true;
    return;
  }

  const { root } = await resolveFolder();
  // Разрешение на папку ещё не дано: не помечаем проверку выполненной, иначе
  // суточная копия пропускалась бы до конца сессии после выдачи доступа.
  if (!root) return;
  dailyChecked = true;

  try {
    const list = await listWorkspaceCopies(root);
    if (list.some(copy => copy.name === workspaceCopyName(Date.now()))) return;
    // Отметка совпала — файл есть и библиотека не менялась: экспорт не нужен.
    if (upToDateWorkspaceCopy(list)) return;
    await writeDailyCopyOnce(root);
  } catch (error) {
    reportError(error, 'storage:workspace-copy-auto', { silent: true });
  }
}

/** Тихий вызов страховки при входе в приложение. */
export function useDailyWorkspaceCopy(): void {
  useEffect(() => {
    void ensureDailyWorkspaceCopy();
  }, []);
}
