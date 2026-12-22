import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DOWNLOAD, IMPORT, LIBRARY, RETRY, STRICT_SCHEMA, WARNING } from '../icons/semantics';
import { useBookStore } from '../../stores/useBookStore';
import { useSyncStore, type SyncConflict } from '../../stores/useSyncStore';
import {
  MAX_SYNC_FILE_BYTES,
  parseSyncPackage,
  readSyncSettings,
  readSyncState,
  resolveSyncBookIds,
  serializeSyncPackage,
  toSyncBookFile,
  writeSyncSettings,
  type SyncBookFile,
  type SyncSettings,
} from '../../utils/sync';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { ReviewMergeDialog } from '../projects/ReviewMergeDialog';
import { SyncBookPickerDialog } from './SyncBookPickerDialog';
import { readBookById } from '../../utils/storage';
import { downloadFile } from '../../utils/exportHelpers';
import { showError, showSuccess } from '../../utils/toast';
import type { Book } from '../../types/book';
import type { ReviewCopyPackage } from '../../utils/reviewCopy';
import { REVIEW_COPY_FORMAT, REVIEW_COPY_VERSION } from '../../utils/reviewCopy';

const statusText = (
  status: string,
  syncing: boolean,
  hasHandle: boolean,
  lastSyncAt: number | null
) => {
  if (syncing || status === 'syncing') return 'Синхронизация…';
  if (status === 'error') return 'Ошибка синхронизации';
  if (!hasHandle) return 'Папка не выбрана';
  if (lastSyncAt) return 'Обмен завершён';
  return 'Готово к обмену';
};

/**
 * «Синхронизация через папку» в настройках сохранения. Пользователь выбирает
 * папку (её разносит облачный клиент), состав книг и запускает обмен; конфликт
 * открывается в общем экране сравнения и не затирает рукопись молча.
 */
export const SyncSettingsCard: React.FC = () => {
  const bookList = useBookStore(state => state.bookList);
  const supported = useSyncStore(state => state.supported);
  const hasHandle = useSyncStore(state => state.hasHandle);
  const folderLabel = useSyncStore(state => state.folderLabel);
  const permission = useSyncStore(state => state.permission);
  const status = useSyncStore(state => state.status);
  const error = useSyncStore(state => state.error);
  const lastSyncAt = useSyncStore(state => state.lastSyncAt);
  const conflicts = useSyncStore(state => state.conflicts);
  const init = useSyncStore(state => state.init);
  const chooseFolder = useSyncStore(state => state.chooseFolder);
  const allowFolder = useSyncStore(state => state.allowFolder);
  const disconnectFolder = useSyncStore(state => state.disconnectFolder);
  const syncNow = useSyncStore(state => state.syncNow);
  const importPackage = useSyncStore(state => state.importPackage);
  const resolveConflict = useSyncStore(state => state.resolveConflict);
  const selectBook = useBookStore(state => state.selectBook);
  const [settings, setSettings] = useState<SyncSettings>(() => readSyncSettings());
  const [mergeConflict, setMergeConflict] = useState<SyncConflict | null>(null);
  const [baseBook, setBaseBook] = useState<Book | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const packageInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void init();
  }, [init]);

  const updateSettings = (next: SyncSettings) => {
    setSettings(next);
    writeSyncSettings(next);
  };

  const isAllMode = settings.bookIds === 'all';
  const selectedIds = useMemo(
    () => resolveSyncBookIds(settings, bookList.map(meta => meta.id)),
    [settings, bookList]
  );
  const selectedTitles = selectedIds.map(
    id => bookList.find(meta => meta.id === id)?.title ?? id
  );
  const selectionSummary =
    selectedTitles.length === 0
      ? 'Книги не выбраны'
      : selectedTitles.length <= 3
        ? `Выбрано ${selectedTitles.length} из ${bookList.length}: ${selectedTitles.join(', ')}`
        : `Выбрано ${selectedTitles.length} из ${bookList.length}: ${selectedTitles.slice(0, 3).join(', ')} и ещё ${selectedTitles.length - 3}`;

  const toggleAll = (checked: boolean) => {
    updateSettings({ ...settings, bookIds: checked ? 'all' : [] });
  };

  const openConflict = async (conflict: SyncConflict) => {
    await selectBook(conflict.bookId);
    const local =
      useBookStore.getState().currentBook?.id === conflict.bookId
        ? useBookStore.getState().currentBook
        : await readBookById(conflict.bookId);
    if (!local) return;
    setBaseBook(local);
    setMergeConflict(conflict);
  };

  const exportPackage = async () => {
    const ids = selectedIds;
    const state = readSyncState();
    const current = useBookStore.getState().currentBook;
    const files: SyncBookFile[] = [];
    for (const id of ids) {
      const local = current?.id === id ? current : await readBookById(id);
      if (local) files.push(toSyncBookFile(local, state.deviceId));
    }
    if (files.length === 0) {
      showError('Нет выбранных книг для пакета синхронизации');
      return;
    }
    downloadFile(
      serializeSyncPackage(files, state.deviceId),
      'orihalc-sync-package.json',
      'application/json;charset=utf-8'
    );
    showSuccess(`Пакет синхронизации сохранён: книг ${files.length}`);
  };

  const importPackageFile = async (file: File) => {
    if (file.size > MAX_SYNC_FILE_BYTES) {
      showError('Пакет синхронизации слишком большой (максимум 64 МиБ).');
      return;
    }
    let text: string;
    try {
      text = await file.text();
    } catch {
      showError('Не удалось прочитать файл пакета синхронизации.');
      return;
    }
    try {
      // Проверяем формат до передачи в стор, чтобы не показывать «успех» для
      // чужого JSON. Сам стор повторно разбирает текст и не доверяет данным.
      if (!parseSyncPackage(text)) {
        showError('Файл не похож на пакет синхронизации Орихалка');
        return;
      }
      const result = await importPackage(text);
      if (result.error) {
        showError(result.error);
      }
      const conflicts = useSyncStore.getState().conflicts;
      showSuccess(
        result.ok && conflicts.length > 0
          ? `Пакет обработан; есть конфликтов: ${conflicts.length}`
          : result.received > 0
            ? `Пакет синхронизации загружен: книг получено ${result.received}`
            : 'Пакет синхронизации обработан — новых книг нет'
      );
    } catch (error) {
      showError(
        `Не удалось применить пакет синхронизации: ${(error as { message?: string })?.message || 'неизвестная ошибка'}`
      );
    }
  };

  const mergePackage: ReviewCopyPackage | null = mergeConflict
    ? {
        format: REVIEW_COPY_FORMAT,
        version: REVIEW_COPY_VERSION,
        baseBookId: mergeConflict.bookId,
        baseTitle: mergeConflict.title,
        exportedAt: mergeConflict.remote.savedAt,
        includeBible: true,
        book: mergeConflict.remote.book,
      }
    : null;

  return (
    <section
      data-testid="sync-settings-card"
      className="min-w-0 rounded-2xl border border-zinc-200/80 bg-card p-5 shadow-sm dark:border-zinc-800"
    >
      <header className="flex items-start gap-3">
        <div className="rounded-xl bg-primary/10 p-2 text-primary dark:bg-primary/15">
          <LIBRARY className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold text-foreground">Синхронизация через папку</h2>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Приложение обменивается книгами через выбранную папку. Облачный клиент (Яндекс Диск,
            OneDrive, Syncthing) разносит её по устройствам. В браузере и PWA автоматический
            обмен недоступен — используйте папку в настольной версии.
          </p>
        </div>
      </header>

      <div className="mt-4 flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 p-3 text-2xs leading-relaxed text-warning">
        <STRICT_SCHEMA className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          Файлы лежат в папке в открытом виде. Доступ к папке и облаку равен доступу к тексту
          рукописи. Ключи API и пароли в синхронизацию не попадают.
        </span>
      </div>

      <div className="mt-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-zinc-50 p-3 text-xs dark:bg-zinc-800/40">
          <span className="min-w-0 flex-1">
            {!supported
              ? 'Этот браузер не умеет выбирать папку — синхронизация доступна в настольной версии.'
              : hasHandle
                ? `Папка: ${folderLabel}${permission === 'granted' || permission === 'unknown' ? '' : ' (нужно разрешение)'}`
                : 'Папка синхронизации не выбрана'}
          </span>
          {supported && !hasHandle && (
            <Button
              type="button"
              onClick={() => void chooseFolder()}
              data-testid="sync-choose-folder"
              className="rounded-xl text-xs"
            >
              Выбрать папку
            </Button>
          )}
          {supported && hasHandle && permission !== 'granted' && permission !== 'unknown' && (
            <Button
              type="button"
              onClick={() => void allowFolder()}
              data-testid="sync-allow-folder"
              className="rounded-xl text-xs"
            >
              Разрешить доступ
            </Button>
          )}
          {supported && hasHandle && (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => void syncNow('manual')}
                disabled={status === 'syncing'}
                data-testid="sync-now"
                className="gap-1.5 rounded-xl text-xs"
              >
                <RETRY className={`h-3.5 w-3.5 ${status === 'syncing' ? 'animate-spin' : ''}`} />
                Синхронизировать
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => void disconnectFolder()}
                className="rounded-xl text-xs"
              >
                Отключить папку
              </Button>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-muted-foreground">
          <span data-testid="sync-status">{statusText(status, status === 'syncing', hasHandle, lastSyncAt)}</span>
          {lastSyncAt && (
            <span>
              Последний обмен: {new Date(lastSyncAt).toLocaleString('ru-RU')}
            </span>
          )}
          {error && (
            <span className="flex items-center gap-1 text-danger">
              <WARNING className="h-3.5 w-3.5" /> {error}
            </span>
          )}
        </div>

        {conflicts.length > 0 && (
          <div className="space-y-2 rounded-xl border border-warning/30 p-3" data-testid="sync-conflicts">
            <div className="text-xs font-semibold text-foreground">
              Конфликты версий: {conflicts.length}
            </div>
            <p className="text-2xs leading-relaxed text-muted-foreground">
              На двух устройствах одну книгу изменили по-разному. Ничего не перезаписано — откройте
              сравнение и выберите правки.
            </p>
            {conflicts.map(conflict => (
              <div
                key={conflict.bookId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-zinc-50 p-2 text-xs dark:bg-zinc-800/50"
              >
                <span className="font-medium text-foreground">{conflict.title}</span>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void openConflict(conflict)}
                  data-testid={`sync-conflict-compare-${conflict.bookId}`}
                  className="h-7 rounded-lg px-2 text-2xs"
                >
                  Сравнить и объединить
                </Button>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2.5 rounded-xl border border-zinc-200/80 p-3 dark:border-zinc-800">
          <div className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
            Что синхронизировать
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-xs">
              <Checkbox
                checked={isAllMode}
                onCheckedChange={value => toggleAll(value === true)}
                data-testid="sync-all-books"
              />
              <span>Все книги ({bookList.length}), включая новые</span>
            </label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPickerOpen(true)}
              data-testid="sync-choose-books"
              className="h-8 shrink-0 rounded-xl px-2.5 text-2xs"
            >
              {isAllMode ? 'Выбрать отдельные…' : 'Изменить выбор…'}
            </Button>
          </div>
          <p
            data-testid="sync-books-summary"
            className="rounded-lg bg-muted/30 px-2.5 py-2 text-2xs leading-relaxed text-muted-foreground"
          >
            {isAllMode
              ? `Синхронизируются все книги, в том числе добавленные позже (${bookList.length}).`
              : selectionSummary}
          </p>
          <p className="text-2xs leading-relaxed text-muted-foreground">
            Книга переносится целиком: текст, главы, сцены, заметки, комментарии, Библия, обложка и
            метаданные. Глобальные настройки приложения и ключи API не синхронизируются.
          </p>
        </div>
      </div>

      <div className="mt-4 space-y-2 rounded-xl border border-zinc-200/80 p-3 dark:border-zinc-800">
        <div className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
          Ручной обмен пакетом
        </div>
        <p className="text-2xs leading-relaxed text-muted-foreground">
          Для веб-версии, PWA или если папка недоступна: сохраните один файл с выбранными книгами
          и откройте его на другом устройстве. Конфликты разрешаются тем же сравнением.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => void exportPackage()}
            data-testid="sync-export-package"
            className="gap-1.5 rounded-xl text-xs"
          >
            <DOWNLOAD className="h-3.5 w-3.5" /> Сохранить пакет
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => packageInputRef.current?.click()}
            data-testid="sync-import-package"
            className="gap-1.5 rounded-xl text-xs"
          >
            <IMPORT className="h-3.5 w-3.5" /> Загрузить пакет
          </Button>
          <input
            ref={packageInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            data-testid="sync-package-file-input"
            onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void importPackageFile(file);
            }}
          />
        </div>
      </div>

      <SyncBookPickerDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        books={bookList}
        selectedIds={selectedIds}
        onApply={ids => updateSettings({ ...settings, bookIds: ids })}
      />

      <ReviewMergeDialog
        open={!!mergeConflict}
        onOpenChange={next => {
          if (!next) setMergeConflict(null);
        }}
        baseBook={baseBook}
        pkg={mergePackage}
        onApplied={() => {
          if (!mergeConflict) return;
          resolveConflict(mergeConflict.bookId, mergeConflict.remoteFingerprint);
          if (hasHandle) void syncNow('conflict-resolved');
        }}
      />
    </section>
  );
};
