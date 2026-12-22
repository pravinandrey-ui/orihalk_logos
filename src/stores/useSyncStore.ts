import { create } from 'zustand';
import type { Book } from '../types/book';
import type { SyncBookFile } from '../utils/sync';
import {
  clearBookDeletionForSync,
  planBookSync,
  parseSyncBookFile,
  parseSyncPackage,
  readSyncSettings,
  resolveSyncBookIds,
  readSyncState,
  serializeSyncBook,
  syncBookFileName,
  syncFingerprint,
  writeSyncState,
} from '../utils/sync';
import {
  clearSyncFolderHandle,
  ensureSyncPermission,
  folderSyncAdapter,
  getSyncFolderHandle,
  pickSyncFolder,
  querySyncPermission,
  saveSyncFolderHandle,
  type SyncPermission,
} from '../utils/syncFolder';
import { useBookStore } from './useBookStore';
import { readBookById } from '../utils/storage';
import { flushPendingContent } from '../utils/pendingEdits';

export interface SyncConflict {
  bookId: string;
  title: string;
  remote: SyncBookFile;
  localFingerprint: string;
  remoteFingerprint: string;
}

export interface SyncPackageImportResult {
  ok: boolean;
  received: number;
  conflicts: number;
  error?: string;
}

interface SyncStoreState {
  supported: boolean;
  hasHandle: boolean;
  folderLabel: string | null;
  permission: SyncPermission;
  status: 'idle' | 'syncing' | 'error';
  error: string | null;
  lastSyncAt: number | null;
  conflicts: SyncConflict[];
  init: () => Promise<void>;
  chooseFolder: () => Promise<void>;
  allowFolder: () => Promise<void>;
  disconnectFolder: () => Promise<void>;
  syncNow: (reason?: string) => Promise<void>;
  /** Загрузить ручной пакет синхронизации с проверкой результатов записи. */
  importPackage: (text: string) => Promise<SyncPackageImportResult>;
  resolveConflict: (bookId: string, remoteFingerprint: string) => void;
}

function selectedBookIds(): string[] {
  const state = readSyncSettings();
  const ids = useBookStore.getState().bookList.map(meta => meta.id);
  return resolveSyncBookIds(state, ids);
}

/**
 * Синхронизация через папку: обмен файлами книг, без сервера и аккаунтов.
 * Конфликт не перезаписывается — автор разрешает его через общий экран сравнения.
 */
export const useSyncStore = create<SyncStoreState>((set, get) => ({
  supported: typeof window !== 'undefined' && typeof (window as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function',
  hasHandle: false,
  folderLabel: null,
  permission: 'unknown',
  status: 'idle',
  error: null,
  lastSyncAt: null,
  conflicts: [],

  init: async () => {
    const handle = await getSyncFolderHandle();
    if (!handle) {
      set({ hasHandle: false, folderLabel: null, permission: 'unknown' });
      return;
    }
    const permission = await querySyncPermission(handle);
    set({
      hasHandle: true,
      folderLabel: handle.name,
      permission,
      lastSyncAt: readSyncState().lastSyncAt ?? null,
    });
  },

  chooseFolder: async () => {
    const handle = await pickSyncFolder();
    if (!handle) return;
    await saveSyncFolderHandle(handle);
    set({ hasHandle: true, folderLabel: handle.name, permission: 'granted', error: null });
    await get().syncNow('folder-picked');
  },

  allowFolder: async () => {
    const handle = await getSyncFolderHandle();
    if (!handle) return;
    const ok = await ensureSyncPermission(handle);
    set({ permission: ok ? 'granted' : 'denied' });
    if (ok) await get().syncNow('permission-allowed');
  },

  disconnectFolder: async () => {
    await clearSyncFolderHandle();
    set({ hasHandle: false, folderLabel: null, permission: 'unknown', conflicts: [], error: null });
  },

  syncNow: async reason => {
    if (get().status === 'syncing') return;
    const handle = await getSyncFolderHandle();
    if (!handle) {
      if (reason === 'auto') return;
      set({ error: 'Папка синхронизации не выбрана' });
      return;
    }
    const permission = await querySyncPermission(handle);
    if (permission !== 'granted' && permission !== 'unknown') {
      set({
        permission,
        hasHandle: true,
        folderLabel: handle.name,
        error: 'Нужно разрешить доступ к папке синхронизации',
      });
      return;
    }
    set({ status: 'syncing', error: null, permission: permission === 'unknown' ? 'granted' : permission });
    try {
      flushPendingContent();
      const adapter = folderSyncAdapter(handle);
      const state = readSyncState();
      const settings = readSyncSettings();
      const ids = selectedBookIds();
      const conflicts: SyncConflict[] = [];
      const errors: string[] = [];
      const readLocal = async (id: string): Promise<Book | null> => {
        const current = useBookStore.getState().currentBook;
        return current?.id === id ? current : await readBookById(id);
      };
      const remoteFingerprintOf = (remote: SyncBookFile): string =>
        remote.fingerprint || syncFingerprint(remote.book);
      const addConflict = (
        bookId: string,
        title: string,
        remote: SyncBookFile,
        localFingerprint: string,
        remoteFingerprint: string
      ): void => {
        const index = conflicts.findIndex(item => item.bookId === bookId);
        const conflict: SyncConflict = {
          bookId,
          title,
          remote,
          localFingerprint,
          remoteFingerprint,
        };
        if (index >= 0) conflicts[index] = conflict;
        else conflicts.push(conflict);
      };

      for (const id of ids) {
        const fileName = syncBookFileName(id);
        const readResult = await adapter.read(fileName);
        if (readResult.status === 'error') {
          const localTitle = (await readLocal(id))?.title ?? id;
          errors.push(
            `Не удалось прочитать файл книги «${localTitle}»: ${readResult.message}. Синхронизация этой книги пропущена.`
          );
          continue;
        }
        let remote: SyncBookFile | null = null;
        if (readResult.status === 'ok') {
          remote = parseSyncBookFile(readResult.content);
          if (!remote) {
            const localTitle = (await readLocal(id))?.title ?? id;
            errors.push(
              `Файл синхронизации книги «${localTitle}» повреждён или не поддерживается — синхронизация не тронула ни файл, ни локальную копию.`
            );
            continue;
          }
        }
        // Сбрасываем отложенный ввод редактора после чтения папки: пока шло
        // чтение, автор мог продолжить писать.
        flushPendingContent();
        const local = await readLocal(id);
        if (!local) continue;
        clearBookDeletionForSync(state, id);
        const decision = planBookSync(local, remote, state.lastSynced[id]);
        if (decision.action === 'push') {
          try {
            await adapter.write(fileName, serializeSyncBook(local, state.deviceId));
            state.lastSynced[id] = decision.localFingerprint;
          } catch (error) {
            errors.push(
              `Не удалось записать книгу «${local.title}» в папку синхронизации: ${
                (error as { message?: string })?.message || 'ошибка записи'
              }`
            );
          }
        } else if (decision.action === 'pull' && remote) {
          flushPendingContent();
          const latest = await readLocal(id);
          const latestFingerprint = latest ? syncFingerprint(latest) : '';
          if (latest && latestFingerprint !== decision.localFingerprint) {
            // Локальная версия изменилась между решением и применением —
            // не затираем свежие правки, показываем конфликт автору.
            addConflict(id, latest.title, remote, latestFingerprint, decision.remoteFingerprint);
            continue;
          }
          if (!latest) continue;
          const applied = useBookStore.getState().applySyncedBook({ ...remote.book, id: local.id });
          if (!applied) {
            errors.push(
              `Не удалось сохранить обновлённую версию книги «${local.title}» — она осталась в папке, локальная копия не отмечена синхронизированной.`
            );
            continue;
          }
          state.lastSynced[id] = decision.remoteFingerprint;
        } else if (decision.action === 'none') {
          state.lastSynced[id] = decision.remoteFingerprint;
        } else if (decision.action === 'conflict' && remote) {
          addConflict(id, local.title, remote, decision.localFingerprint, decision.remoteFingerprint);
        }
      }

      // Новые книги, появившиеся в папке с другого устройства. Автоматически
      // принимаем их только в режиме «Все книги»; при явном списке состав не
      // расширяется без решения автора.
      if (settings.bookIds === 'all') {
        const knownNames = new Set(ids.map(syncBookFileName));
        let remoteNames: string[] = [];
        try {
          remoteNames = await adapter.list();
        } catch (error) {
          errors.push(
            `Не удалось прочитать список файлов папки синхронизации: ${
              (error as { message?: string })?.message || 'ошибка доступа'
            }`
          );
        }
        for (const name of remoteNames) {
          if (knownNames.has(name)) continue;
          const readResult = await adapter.read(name);
          if (readResult.status === 'missing') continue;
          if (readResult.status === 'error') {
            errors.push(`Не удалось прочитать файл синхронизации «${name}»: ${readResult.message}`);
            continue;
          }
          const remote = parseSyncBookFile(readResult.content);
          if (!remote) {
            errors.push(
              `Файл синхронизации «${name}» повреждён или не поддерживается — он оставлен без изменений.`
            );
            continue;
          }
          const bookId = remote.bookId || remote.book.id;
          if (ids.includes(bookId)) continue;
          // Локально удалённую книгу папка не возвращает без явного импорта.
          if (state.deleted?.[bookId]) continue;
          if (await readLocal(bookId)) continue;
          flushPendingContent();
          const applied = useBookStore.getState().applySyncedBook({ ...remote.book, id: bookId });
          if (!applied) {
            errors.push(
              `Не удалось сохранить новую книгу «${remote.book.title}» из папки синхронизации.`
            );
            continue;
          }
          state.lastSynced[bookId] = remoteFingerprintOf(remote);
          clearBookDeletionForSync(state, bookId);
        }
      }

      state.lastSyncAt = Date.now();
      writeSyncState(state);
      set({
        status: 'idle',
        error: errors.length > 0 ? errors.join(' ') : null,
        lastSyncAt: state.lastSyncAt,
        conflicts,
        folderLabel: handle.name,
        hasHandle: true,
      });
    } catch (error) {
      set({
        status: 'error',
        error: (error as { message?: string })?.message || 'Не удалось синхронизировать папку',
      });
    }
  },

  importPackage: async text => {
    const pkg = parseSyncPackage(text);
    if (!pkg) {
      return {
        ok: false,
        received: 0,
        conflicts: get().conflicts.length,
        error: 'Файл не похож на пакет синхронизации Орихалка',
      };
    }
    const state = readSyncState();
    const conflicts = [...get().conflicts];
    const errors: string[] = [];
    let received = 0;
    const readLocal = async (id: string): Promise<Book | null> => {
      const current = useBookStore.getState().currentBook;
      return current?.id === id ? current : await readBookById(id);
    };
    const addConflict = (
      bookId: string,
      title: string,
      remote: SyncBookFile,
      localFingerprint: string,
      remoteFingerprint: string
    ): void => {
      const index = conflicts.findIndex(item => item.bookId === bookId);
      const conflict: SyncConflict = {
        bookId,
        title,
        remote,
        localFingerprint,
        remoteFingerprint,
      };
      if (index >= 0) conflicts[index] = conflict;
      else conflicts.push(conflict);
    };
    for (const remote of pkg.books) {
      const bookId = remote.bookId || remote.book.id;
      try {
        flushPendingContent();
        const local = await readLocal(bookId);
        if (!local) {
          const applied = useBookStore.getState().applySyncedBook({ ...remote.book, id: bookId });
          if (!applied) {
            errors.push(`Не удалось сохранить книгу «${remote.book.title}» из пакета.`);
            continue;
          }
          state.lastSynced[bookId] = remote.fingerprint || syncFingerprint(remote.book);
          clearBookDeletionForSync(state, bookId);
          received += 1;
          continue;
        }
        const decision = planBookSync(local, remote, state.lastSynced[bookId]);
        if (decision.action === 'pull') {
          flushPendingContent();
          const latest = await readLocal(bookId);
          const latestFingerprint = latest ? syncFingerprint(latest) : '';
          if (latest && latestFingerprint !== decision.localFingerprint) {
            addConflict(bookId, latest.title, remote, latestFingerprint, decision.remoteFingerprint);
            continue;
          }
          if (!latest) continue;
          const applied = useBookStore.getState().applySyncedBook({ ...remote.book, id: bookId });
          if (!applied) {
            errors.push(`Не удалось сохранить обновлённую книгу «${local.title}» из пакета.`);
            continue;
          }
          state.lastSynced[bookId] = decision.remoteFingerprint;
          clearBookDeletionForSync(state, bookId);
          received += 1;
        } else if (decision.action === 'none') {
          state.lastSynced[bookId] = decision.remoteFingerprint;
          clearBookDeletionForSync(state, bookId);
        } else if (decision.action === 'conflict') {
          addConflict(bookId, local.title, remote, decision.localFingerprint, decision.remoteFingerprint);
        }
      } catch (error) {
        errors.push(
          `Ошибка разбора книги «${remote.book.title}»: ${
            (error as { message?: string })?.message || 'неизвестная ошибка'
          }`
        );
      }
    }
    writeSyncState(state);
    set({
      conflicts,
      lastSyncAt: Date.now(),
      status: 'idle',
      error: errors.length > 0 ? errors.join(' ') : null,
    });
    return {
      ok: errors.length === 0,
      received,
      conflicts: conflicts.length,
      ...(errors.length > 0 ? { error: errors.join(' ') } : {}),
    };
  },

  resolveConflict: (bookId, remoteFingerprint) => {
    const state = readSyncState();
    // После ручного слияния база — версия из папки; следующий проход отправит
    // уже объединённый локальный результат как новое изменение.
    state.lastSynced[bookId] = remoteFingerprint;
    writeSyncState(state);
    set({ conflicts: get().conflicts.filter(conflict => conflict.bookId !== bookId) });
  },
}));

/** Хук автосинхронизации в оболочке приложения: запуск, фокус и раз в 5 минут. */
export function startAutoFolderSync(): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const state = useSyncStore.getState();
  void state.init();
  const run = () => {
    const current = useSyncStore.getState();
    if (!current.hasHandle || (current.permission !== 'granted' && current.permission !== 'unknown')) {
      return;
    }
    void current.syncNow('auto');
  };
  const initial = window.setTimeout(run, 2500);
  const timer = window.setInterval(run, 5 * 60_000);
  const onFocus = () => run();
  const onVisible = () => {
    if (document.visibilityState === 'visible') run();
  };
  window.addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    window.clearTimeout(initial);
    window.clearInterval(timer);
    window.removeEventListener('focus', onFocus);
    document.removeEventListener('visibilitychange', onVisible);
  };
}

