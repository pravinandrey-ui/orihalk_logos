/**
 * Состояние зеркала для интерфейса: возможности окружения, выбранная папка,
 * последняя синхронизация и кольцевые копии.
 *
 * Хук — единственное место, где интерфейс трогает папку на диске: выбор папки и
 * запрос разрешения обязаны идти из жеста пользователя, поэтому они живут
 * здесь, а не в очереди записи. Очередь (`mirrorQueue`) о папке знает только
 * через шов `FolderChannel` и никогда не просит разрешение сама.
 *
 * Канал папки один — браузерный: `showDirectoryPicker` + handle в IndexedDB
 * (`mirrorHandleStore.ts`). Десктопная сборка с системным диалогом Rust снята
 * вместе с exe, поэтому ветки «путь в настройках устройства» здесь больше нет.
 *
 * Причина отказа выбора папки показывается инлайном под строкой (слой диалога,
 * `utils/dialogGuard.ts`), поэтому у неё своё поле `pickError`. В журнал едут
 * только настоящие отказы: диалог отказал, нет разрешения на запись, диалог не
 * показан. Отмена автором и «нет API» — не сбои: «нет API» и так виден строкой
 * фактов окружения, а «закрыл» — не ошибка.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  browserFolderChannel,
  clearDirectoryHandle,
  createOpfsRingTarget,
  detectMirrorSupport,
  ensurePermission,
  flushMirror,
  folderLabelFor,
  getDirectoryHandle,
  getMirrorSnapshot,
  getRingHistory,
  listRingBackups,
  queryFolderPermission,
  readMirrorEnv,
  readMirrorMeta,
  requestMirror,
  saveDirectoryHandle,
  subscribeMirrorState,
  subscribeRingHistory,
  type MirrorDirHandle,
  type MirrorEnvFacts,
  type MirrorSnapshot,
  type MirrorSupport,
  type PermissionSnapshot,
  type RingHistory,
} from '../utils/storage/mirrorIndex';
import { STORAGE_KEYS } from '../utils/storageKeys';
import { getString, remove, setString } from '../utils/localStore';
import { reportError } from '../utils/errorReporter';
import {
  FOLDER_NOT_REMEMBERED_TEXT,
  FOLDER_PERMISSION_DENIED_TEXT,
  FOLDER_PICK_UNSUPPORTED_TEXT,
  folderPickErrorText,
  folderPickNotShownText,
  mirrorEnvDetail,
} from '../utils/storage/mirrorLabels';

/** Состояние папки: подпись, разрешение на запись и наличие handle. */
interface MirrorFolderState {
  label: string | null;
  permission: PermissionSnapshot;
  hasHandle: boolean;
}

interface MirrorStatusView {
  support: MirrorSupport;
  /**
   * Факты окружения: браузер, защищённость адреса, встроенное окно, наличие
   * выбора папки, OPFS и памяти handle. Показываются строкой в раскрывашке
   * «Где лежит копия» — вопрос «почему папка не выбирается?» решается там.
   */
  env: MirrorEnvFacts;
  snapshot: MirrorSnapshot;
  folder: MirrorFolderState;
  ring: RingHistory;
  /**
   * Время последней записи: свежее из очереди, иначе — прочитанное из
   * `meta.json` на диске. Без второго источника строка после перезагрузки
   * всегда говорила бы «ещё не записано», хотя файл уже лежит.
   */
  lastWriteAt: number | null;
  /** Браузер требует жест, чтобы вернуть доступ к папке. */
  needsPermission: boolean;
  /**
   * Причина отказа выбора папки — для инлайна под строкой состояния.
   * `null` — отказа не было.
   */
  pickError: string | null;
  /**
   * Диалог выбора папки открыт прямо сейчас. Второй вызов отменил бы первый
   * (браузер отвечает на это `AbortError` уже открытому диалогу), поэтому пока
   * флаг поднят, кнопки выбора заблокированы.
   */
  pickerBusy: boolean;
  /** Первый выбор папки. */
  chooseFolder: () => Promise<void>;
  /** Перевыбор папки, когда она уже выбрана: старый handle больше не запирает. */
  changeFolder: () => Promise<void>;
  allowFolder: () => Promise<void>;
  disconnectFolder: () => Promise<void>;
}

interface PickerScope {
  showDirectoryPicker?: (options?: {
    mode?: 'read' | 'readwrite';
    id?: string;
  }) => Promise<MirrorDirHandle>;
}

/**
 * Исход выбора папки: четыре разных ответа вместо одного `null`.
 *
 * `null` сливал «API нет», «автор передумал» и «диалог не показался» в один
 * молчаливый выход — именно поэтому автор видел «папка не выбрана» и не видел
 * причины. Теперь каждый исход назван, а нештатные ещё и попадают в журнал.
 */
type PickOutcome =
  | { kind: 'picked'; handle: MirrorDirHandle }
  /**
   * `AbortError` — это **либо** «автор закрыл диалог», **либо** «браузер не
   * показал диалог» (нет фокуса, скрытая вкладка, открытые DevTools). Различить
   * их можно только окружением в момент отказа, поэтому факт снимается здесь.
   */
  | { kind: 'cancelled'; shown: boolean; hiddenTab: boolean }
  | { kind: 'unsupported' }
  | { kind: 'failed'; error: unknown };

/** Системный выбор папки. Ошибку не бросает: она становится исходом `failed`. */
async function pickDirectory(): Promise<PickOutcome> {
  if (typeof window === 'undefined') return { kind: 'unsupported' };
  const scope = window as unknown as PickerScope;
  if (typeof scope.showDirectoryPicker !== 'function') return { kind: 'unsupported' };
  try {
    const handle = await scope.showDirectoryPicker({ mode: 'readwrite', id: 'orichalc-mirror' });
    return { kind: 'picked', handle };
  } catch (error) {
    // `AbortError` — не всегда «передумал»: во встроенном окне и в
    // нефокусированной вкладке (а также при открытых DevTools) браузер отдаёт
    // его, не показав диалог. Поэтому здесь же снимается окружение: различие
    // «закрыл» / «не показан» решается не догадкой, а фактом.
    if ((error as { name?: string })?.name === 'AbortError') {
      const focused = typeof document === 'undefined' ? true : document.hasFocus();
      const visible =
        typeof document === 'undefined' ? true : document.visibilityState === 'visible';
      return { kind: 'cancelled', shown: focused && visible, hiddenTab: !visible };
    }
    return { kind: 'failed', error };
  }
}

/**
 * След нештатного исхода выбора папки в журнале — с фактами окружения.
 *
 * Без фактов запись «выбор папки отменён» ничего не объясняет: непонятно, был
 * ли вообще `showDirectoryPicker`, защищён ли адрес и не встроенное ли окно.
 */
function logPickOutcome(outcome: string, env: MirrorEnvFacts, error?: unknown): void {
  const message = new Error(`Выбор папки: ${outcome} · ${mirrorEnvDetail(env)}`);
  reportError(error ?? message, 'storage:mirror-pick', { silent: true });
}

const EMPTY_FOLDER: MirrorFolderState = {
  label: null,
  permission: 'unknown',
  hasHandle: false,
};

/**
 * Хук плашки «Сохранение и копии». `bookId` — книга, для которой показываем
 * историю копий: она у каждой книги своя.
 */
export function useMirrorStatus(bookId: string | null): MirrorStatusView {
  const [support] = useState<MirrorSupport>(() => detectMirrorSupport());
  // Факты окружения за сессию не меняются: браузер, адрес и окно те же.
  const [env] = useState<MirrorEnvFacts>(() => readMirrorEnv());
  const [snapshot, setSnapshot] = useState<MirrorSnapshot>(() => getMirrorSnapshot());
  const [folder, setFolder] = useState<MirrorFolderState>(EMPTY_FOLDER);
  const [pickError, setPickError] = useState<string | null>(null);
  // Предохранитель от второго диалога: ref — синхронный (клики приходят быстрее
  // рендера), state — для выключенной кнопки.
  const pickingRef = useRef(false);
  const [pickerBusy, setPickerBusy] = useState(false);
  const [ring, setRing] = useState<RingHistory>(() => getRingHistory(bookId ?? ''));
  const [storedWriteAt, setStoredWriteAt] = useState<number | null>(null);

  useEffect(() => subscribeMirrorState(setSnapshot), []);

  // Факт записи переживает перезагрузку: снимок очереди живёт в памяти, а
  // `meta.json` книги в OPFS — на диске. Читаем один раз на книгу.
  useEffect(() => {
    if (!bookId || !support.opfs) {
      setStoredWriteAt(null);
      return;
    }
    let cancelled = false;
    void readMirrorMeta(bookId).then(meta => {
      if (!cancelled) setStoredWriteAt(meta.mirroredAt);
    });
    return () => {
      cancelled = true;
    };
  }, [bookId, support.opfs]);

  // Папка: handle живёт в IndexedDB. После перезагрузки браузер может вернуть
  // `prompt` — тогда нужна кнопка «Разрешить доступ».
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const handle = await getDirectoryHandle();
      if (cancelled) return;
      if (!handle) {
        setFolder({ ...EMPTY_FOLDER, label: getString(STORAGE_KEYS.mirrorFolderLabel) });
        return;
      }
      const permission = await queryFolderPermission(handle);
      if (cancelled) return;
      setFolder({
        label: folderLabelFor(handle.name),
        permission,
        hasHandle: true,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Кольцо копий: сначала известное состояние, затем чтение каталога OPFS —
  // оно и есть правда (история в памяти пуста после перезагрузки).
  useEffect(() => {
    if (!bookId) {
      setRing(getRingHistory(''));
      return;
    }
    setRing(getRingHistory(bookId));
    const unsubscribe = subscribeRingHistory((id, history) => {
      if (id === bookId) setRing(history);
    });
    if (support.opfs) {
      void listRingBackups(createOpfsRingTarget(), bookId).catch(error => {
        reportError(error, 'storage:mirror-backup-list', { silent: true });
      });
    }
    return unsubscribe;
  }, [bookId, support.opfs]);

  const requestAfterFolderChange = useCallback(
    (reason: string) => {
      if (!bookId) return;
      requestMirror(bookId, reason);
      void flushMirror(reason);
    },
    [bookId]
  );

  /**
   * Выбор папки. Один путь на первый выбор и на перевыбор: старый handle не
   * запирает новый. Отказ показывается инлайном, а не тостом: строка состояния —
   * то место, где автор ищет папку.
   *
   * **Инвариант порядка:** `showDirectoryPicker` — первое действие обработчика,
   * до state-обновлений и до первого `await`. Диалог привязан к жесту:
   * «подготовка» (любой `await`) перед вызовом съедает активацию, и браузер
   * молча не показывает диалог — автор видит отмену. Порядок закреплён
   * e2e-стражем: `e2e-tests/mirror-folder.spec.ts` читает
   * `navigator.userActivation.isActive` в момент вызова подменённого пикера.
   */
  const chooseFolder = useCallback(async () => {
    // Один диалог за раз: второй `showDirectoryPicker`, пока первый не завершён,
    // отменяет первый — и уже выбранная папка теряется вместе с отменой.
    if (pickingRef.current) return;

    // 1. Диалог — первым действием (см. инвариант выше).
    const picking = pickDirectory();
    // 2. Всё остальное — строго после вызова: предохранитель и подготовка.
    pickingRef.current = true;
    setPickerBusy(true);
    setPickError(null);
    try {
      const outcome = await picking;
      if (outcome.kind === 'unsupported') {
        // Нет API — это факт окружения, а не сбой: текст называет его и путь
        // дальше, а строка фактов окружения говорит то же самое. В журнал такой
        // безобидный исход не пишется.
        setPickError(FOLDER_PICK_UNSUPPORTED_TEXT);
        return;
      }
      if (outcome.kind === 'cancelled') {
        // «Закрыл» ≠ «не показан»: закрыл автор — молчание; браузер не показал
        // диалог (нет фокуса, скрытая вкладка, DevTools) — причина инлайном,
        // потому что автор нажал кнопку и не увидел ничего.
        if (!outcome.shown) {
          setPickError(folderPickNotShownText(outcome.hiddenTab));
          logPickOutcome('диалог не показан', env);
        }
        return;
      }
      if (outcome.kind === 'failed') {
        setPickError(folderPickErrorText(outcome.error));
        logPickOutcome('диалог отказал', env, outcome.error);
        return;
      }

      const picked = outcome.handle;
      const granted = await ensurePermission(picked);
      if (!granted) {
        // Отказ разрешения раньше молчал: папка «есть», а файл в неё не ложится.
        setPickError(FOLDER_PERMISSION_DENIED_TEXT);
        logPickOutcome('нет разрешения на запись', env);
        setFolder({
          ...EMPTY_FOLDER,
          label: folderLabelFor(picked.name),
          permission: 'denied',
          hasHandle: true,
        });
        return;
      }
      // Результат сохранения handle проверяется: без IndexedDB папка живёт
      // только до перезагрузки, и молчать об этом — терять выбор автора молча.
      const remembered = await saveDirectoryHandle(picked);
      const channel = browserFolderChannel(picked);
      setString(STORAGE_KEYS.mirrorFolderLabel, channel.label);
      setFolder({
        label: channel.label,
        permission: 'granted',
        hasHandle: true,
      });
      if (!remembered) setPickError(FOLDER_NOT_REMEMBERED_TEXT);
      requestAfterFolderChange('folder-picked');
    } catch (error) {
      setPickError(folderPickErrorText(error));
      logPickOutcome('выбор папки не выполнен', env, error);
    } finally {
      pickingRef.current = false;
      setPickerBusy(false);
    }
  }, [env, requestAfterFolderChange]);

  /** Перевыбор при уже выбранной папке — тот же путь, другое имя входа. */
  const changeFolder = chooseFolder;

  const allowFolder = useCallback(async () => {
    const handle = await getDirectoryHandle();
    if (!handle) {
      setFolder(EMPTY_FOLDER);
      return;
    }
    const granted = await ensurePermission(handle);
    setFolder({
      label: folderLabelFor(handle.name),
      permission: granted ? 'granted' : 'denied',
      hasHandle: true,
    });
    if (granted) requestAfterFolderChange('folder-allowed');
  }, [requestAfterFolderChange]);

  const disconnectFolder = useCallback(async () => {
    setPickError(null);
    await clearDirectoryHandle();
    remove(STORAGE_KEYS.mirrorFolderLabel);
    setFolder(EMPTY_FOLDER);
    // Зеркало в OPFS остаётся: отключается только запись в папку автора.
    requestAfterFolderChange('folder-off');
  }, [requestAfterFolderChange]);

  return {
    support,
    env,
    snapshot,
    folder,
    ring,
    lastWriteAt: snapshot.lastSyncedAt ?? storedWriteAt,
    needsPermission:
      folder.hasHandle && (folder.permission === 'prompt' || folder.permission === 'denied'),
    pickError,
    pickerBusy,
    chooseFolder,
    changeFolder,
    allowFolder,
    disconnectFolder,
  };
}
