import { create } from 'zustand';
import { updateErrorMessage, type UpdateMessageCode } from '../data/errorMessages';
import { reportError } from '../utils/errorReporter';
import { getJSON, setJSON } from '../utils/localStore';
import { canRegisterServiceWorker, isDesktopRuntime } from '../utils/platform';
import { STORAGE_KEYS } from '../utils/storageKeys';
import {
  applyWebUpdate,
  checkForUpdates,
  isWebChannelRegistrationFailed,
  isWebUpdateReady,
  subscribeWebChannel,
  subscribeWebUpdate,
  type UpdateInfo,
  type UpdateStatus,
} from '../utils/updates';

/**
 * Состояние обновлений — **одно на приложение**.
 *
 * Почему стор, а не локальное состояние карточки: обновление проверяется фоном
 * при старте, показывается точкой на бейдже версии и запускается из палитры
 * команд. Три входа не могут держать три копии одного статуса.
 *
 * Что хранится на устройстве (`STORAGE_KEYS.updates`, ключ в `NEVER_BACKUP`):
 * тумблер автопроверки, время последней проверки, отложенная версия и флаг
 * «установлено как приложение». Это привычка устройства, а не данные книги.
 *
 * Единственный сетевой запрос «сам по себе» — суточная проверка; он отключаем
 * тумблером и описан в README и `SECURITY.md`.
 */

/** Период фоновой проверки: раз в сутки, не чаще. */
const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

interface UpdatePrefs {
  /** Проверять обновления сама при запуске (по умолчанию да). */
  autoCheck: boolean;
  /** Когда проверяли последний раз (ms) — троттлинг суточного запроса. */
  lastCheckAt: number | null;
  /** Версия, отложенная кнопкой «Позже»: сама больше не всплывает. */
  skippedVersion: string | null;
  /** Приложение установлено на устройство (PWA). */
  installed: boolean;
}

/** Почему веб-канал обновления недоступен. */
export type WebUpdateChannelReason = 'desktop' | 'unsupported' | 'registration-failed';

/** Доступен ли канал service worker'а; причина нужна карточке для честного текста. */
export interface WebUpdateChannelState {
  available: boolean;
  reason: WebUpdateChannelReason | null;
}

interface UpdateState extends UpdatePrefs {
  status: UpdateStatus;
  info: UpdateInfo | null;
  /** Проценты применения обновления; `null` — прогресс неизвестен. */
  progress: number | null;
  /** Текст инлайн-ошибки в карточке (без тоста). */
  error: string | null;
  /** Готова ли новая версия в service worker'е (веб-канал). */
  webReady: boolean;
  /** Канал веб-обновления: недоступен — значит фоновая подготовка не работает. */
  webChannel: WebUpdateChannelState;
  setAutoCheck: (value: boolean) => void;
  markInstalled: () => void;
  /** «Позже»: эта версия больше не всплывает сама. */
  dismiss: () => void;
  /** Проверка обновления. `force` игнорирует троттлинг и тумблер (кнопка). */
  check: (options?: { force?: boolean }) => Promise<void>;
  /** Применить обновление. `false` — применять нечего (нет канала/версии). */
  apply: () => Promise<boolean>;
  /** Перечитать готовность service worker'а (подписка уже стоит, но нужен и опрос). */
  refreshWebReady: () => void;
  /** Уточнить канал после стартовой регистрации (её могло не быть или она упала). */
  refreshWebChannel: () => void;
}

const DEFAULT_PREFS: UpdatePrefs = {
  autoCheck: true,
  lastCheckAt: null,
  skippedVersion: null,
  installed: false,
};

function readPrefs(): UpdatePrefs {
  const stored = getJSON<Partial<UpdatePrefs>>(STORAGE_KEYS.updates);
  if (!stored || typeof stored !== 'object') return { ...DEFAULT_PREFS };
  return {
    autoCheck: typeof stored.autoCheck === 'boolean' ? stored.autoCheck : DEFAULT_PREFS.autoCheck,
    lastCheckAt: typeof stored.lastCheckAt === 'number' ? stored.lastCheckAt : null,
    skippedVersion:
      typeof stored.skippedVersion === 'string' ? stored.skippedVersion : null,
    installed: stored.installed === true,
  };
}

function writePrefs(prefs: UpdatePrefs): void {
  setJSON(STORAGE_KEYS.updates, prefs);
}

/**
 * Канал веб-обновления на этом запуске.
 *
 * Порядок причин важнее гейта service worker'а: в Electron origin тоже localhost,
 * поэтому воркер технически возможен, но обновления оболочки живут в её меню и на
 * странице релиза. Обещать «подготовку в фоне» в десктопе было бы неправдой.
 */
function detectWebChannel(): WebUpdateChannelState {
  if (isDesktopRuntime()) return { available: false, reason: 'desktop' };
  if (!canRegisterServiceWorker()) return { available: false, reason: 'unsupported' };
  if (isWebChannelRegistrationFailed()) {
    return { available: false, reason: 'registration-failed' };
  }
  return { available: true, reason: null };
}

/** Настройки обновления для бэкапа не собираются: ключ в `NEVER_BACKUP`. */
export const useUpdateStore = create<UpdateState>((set, get) => {
  // Появление ожидающего воркера — это и есть «доступно обновление» в вебе.
  // Сам факт ожидающего воркера опровергает ошибку регистрации: канал работает.
  subscribeWebUpdate(() => {
    const webReady = isWebUpdateReady();
    set(state => ({
      webReady,
      ...(webReady && state.webChannel.reason === 'registration-failed'
        ? { webChannel: { available: true, reason: null } }
        : {}),
    }));
  });

  // `registerWebChannel` помечает отказ регистрации отдельным событием — без
  // записи в журнал ошибок: в статической сборке/Playwright это ожидаемое
  // состояние, а не сбой приложения.
  subscribeWebChannel(() => {
    const current = get();
    if (!current.webChannel.available || current.webReady) return;
    set({ webChannel: { available: false, reason: 'registration-failed' } });
  });

  const persist = (patch: Partial<UpdatePrefs>) => {
    const current = get();
    const next: UpdatePrefs = {
      autoCheck: patch.autoCheck ?? current.autoCheck,
      lastCheckAt: patch.lastCheckAt === undefined ? current.lastCheckAt : patch.lastCheckAt,
      skippedVersion:
        patch.skippedVersion === undefined ? current.skippedVersion : patch.skippedVersion,
      installed: patch.installed ?? current.installed,
    };
    writePrefs(next);
    set(patch);
  };

  return {
    ...readPrefs(),
    status: 'idle',
    info: null,
    progress: null,
    error: null,
    webReady: isWebUpdateReady(),
    webChannel: detectWebChannel(),

    setAutoCheck: value => {
      persist({ autoCheck: value });
      if (value) void get().check({ force: true });
    },

    markInstalled: () => persist({ installed: true }),

    dismiss: () => {
      const version = get().info?.version ?? null;
      persist({ skippedVersion: version });
    },

    refreshWebReady: () => set({ webReady: isWebUpdateReady() }),

    refreshWebChannel: () => {
      // Только свойства сборки/origin. Неудачную регистрацию сообщает журнал
      // (`updates.register`), а пустой `getRegistrations()` в первый миг ещё не
      // значит «канала нет»: регистрация могла просто не завершиться.
      set({ webChannel: detectWebChannel() });
    },

    check: async ({ force = false } = {}) => {
      const state = get();
      if (state.status === 'checking') return;
      const now = Date.now();
      const stale =
        state.lastCheckAt === null || now - state.lastCheckAt >= UPDATE_CHECK_INTERVAL_MS;
      // Фоновая проверка молчит, если тумблер выключен или сутки не прошли.
      if (!force && (!state.autoCheck || !stale)) return;

      set({ status: 'checking', error: null });
      try {
        const result = await checkForUpdates();
        if (result.kind === 'error') {
          // Неудачная проверка тоже считается проверкой: иначе фоновая
          // проверка повторяется на каждом запуске и при каждом переключении
          // тумблера, хотя причина (сеть/403) не изменилась. Ручная проверка
          // идёт с `force` и по-прежнему срабатывает сразу.
          persist({ lastCheckAt: now });
          set({
            status: 'error',
            error: updateErrorMessage(result.code as UpdateMessageCode),
          });
          reportError(
            new Error(`updates.check: ${result.code}`),
            'updates.check',
            { silent: true }
          );
          return;
        }
        persist({ lastCheckAt: now });
        if (result.kind === 'available') {
          set({ status: 'available', info: result.info, error: null });
          return;
        }
        set({ status: 'current', info: null, error: null });
      } catch (error) {
        // Сеть: причина одна для пользователя — «не удалось проверить».
        // Метку времени ставим и здесь — см. комментарий в ветке `result.kind`.
        persist({ lastCheckAt: now });
        set({ status: 'error', error: updateErrorMessage('failed') });
        reportError(error, 'updates.check', { silent: true });
      }
    },

    apply: async () => {
      const state = get();
      if (!state.info && !isWebUpdateReady()) return false;
      const applied = applyWebUpdate();
      if (!applied) {
        set({ error: updateErrorMessage('apply-failed') });
        return false;
      }
      return true;
    },
  };
});
