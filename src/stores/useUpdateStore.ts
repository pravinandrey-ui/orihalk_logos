import { create } from 'zustand';
import { updateErrorMessage, type UpdateMessageCode } from '../data/errorMessages';
import { reportError } from '../utils/errorReporter';
import { getJSON, setJSON } from '../utils/localStore';
import { STORAGE_KEYS } from '../utils/storageKeys';
import {
  applyWebUpdate,
  checkForUpdates,
  isWebUpdateReady,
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
 * тумблером и описан в README и `docs/SECURITY_AUDIT.md`.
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

interface UpdateState extends UpdatePrefs {
  status: UpdateStatus;
  info: UpdateInfo | null;
  /** Проценты применения обновления; `null` — прогресс неизвестен. */
  progress: number | null;
  /** Текст инлайн-ошибки в карточке (без тоста). */
  error: string | null;
  /** Готова ли новая версия в service worker'е (веб-канал). */
  webReady: boolean;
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

/** Настройки обновления для бэкапа не собираются: ключ в `NEVER_BACKUP`. */
export const useUpdateStore = create<UpdateState>((set, get) => {
  // Появление ожидающего воркера — это и есть «доступно обновление» в вебе.
  subscribeWebUpdate(() => set({ webReady: isWebUpdateReady() }));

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
