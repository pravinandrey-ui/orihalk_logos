import React, { useState } from 'react';
import {
  ChevronDown,
  FolderPlus,
  FolderSync,
  HardDrive,
  History,
  Info,
  RefreshCw,
  ShieldCheck,
  ShieldQuestion,
  Unlink,
} from 'lucide-react';
import type { StorageStatus } from '../../utils/storage';
import { formatBytes, formatPercent } from '../../utils/bytes';
import { countLabel } from '../../utils/pluralize';
import { formatAbsoluteDateTime, formatClockTime } from '../../utils/time';
import { useMirrorStatus } from '../../hooks/useMirrorStatus';
import {
  BACKEND_LABELS,
  mirrorDiskLabel,
  mirrorEnvDetail,
  mirrorErrorTitle,
  ringHistoryLabel,
} from '../../utils/storage/mirrorLabels';
import { flushMirror, requestMirror } from '../../utils/storage/mirrorIndex';
import { emitAppCommand } from '../../utils/commandBus';
import { StorageBreakdownPanel } from './StorageBreakdownPanel';

/**
 * Плашка «Сохранность книги» на списке книг.
 *
 * Автору важны два обещания: рукопись сохранена в браузере и куда легла её
 * копия. Технические детали (байты, квота, backend, разбивка, факты окружения)
 * спрятаны в раскрывающихся «Подробностях хранилища» — они отвечают на вопрос
 * «почему?», а не занимают первый экран.
 */
export interface StorageStatusBarProps {
  status: StorageStatus;
  bookCount: number;
  storyCount: number;
  /** Книга, для которой показываем историю копий. */
  bookId?: string | null;
}

const ACTION_BUTTON =
  'inline-flex shrink-0 items-center gap-1.5 rounded-full border border-zinc-200 px-2.5 py-1 text-2xs font-medium text-zinc-600 transition-colors hover:border-primary/40 hover:text-primary disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:border-primary/40';

const STORAGE_ROW =
  'grid grid-cols-1 items-start gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-3';

export const StorageStatusBar: React.FC<StorageStatusBarProps> = ({
  status,
  bookCount,
  storyCount,
  bookId = null,
}) => {
  const usedBytes = status.usedBytes ?? status.usedKb * 1024;
  const appBytes = status.appBytes ?? usedBytes;
  const quotaBytes =
    status.quotaBytes ?? (status.quotaKb !== undefined ? status.quotaKb * 1024 : undefined);
  const ratio =
    quotaBytes && quotaBytes > 0
      ? usedBytes / quotaBytes
      : Math.max(0, 100 - status.availablePercent) / 100;
  const nearQuota = status.isNearQuota || ratio >= 0.85;

  const [detailsOpen, setDetailsOpen] = useState(false);
  const [showCopyLocation, setShowCopyLocation] = useState(false);
  const [retryBusy, setRetryBusy] = useState(false);
  const mirror = useMirrorStatus(bookId);
  const canPickFolder = mirror.support.directoryPicker;
  const disk = mirrorDiskLabel({
    support: mirror.support,
    state: mirror.snapshot.state,
    lastSyncedAt: mirror.lastWriteAt,
    folderLabel: mirror.folder.label,
    hasFolder: mirror.folder.hasHandle,
    needsPermission: mirror.needsPermission,
    folderWritten: mirror.snapshot.folderWritten,
    folderConflict: mirror.snapshot.folderConflict,
  });

  const saveFailed = mirror.snapshot.state === 'error';
  const saveTime = mirror.lastWriteAt ? ` · ${formatClockTime(mirror.lastWriteAt)}` : '';
  const saveHeadline = saveFailed
    ? 'Не удалось сохранить рукопись в браузере'
    : mirror.lastWriteAt
      ? 'Рукопись сохранена в этом браузере'
      : 'Рукопись сохраняется в этом браузере автоматически';

  const folderHeadline = (() => {
    if (!mirror.support.opfs) return 'Хранилище браузера недоступно';
    if (mirror.snapshot.state === 'off') return 'Копирование в папку выключено';
    if (!canPickFolder) return 'Копия в папке недоступна в этом окружении';
    if (mirror.folder.hasHandle) {
      const name = mirror.folder.label ?? 'без имени';
      if (mirror.snapshot.folderConflict)
        return `Копия в папке «${name}»: найдена более новая версия, файл не перезаписан`;
      if (mirror.needsPermission) return `Копия в папке «${name}»: нужно разрешение`;
      if (mirror.snapshot.folderWritten === false) return `Копия в папке «${name}»: файл не записан`;
      if (mirror.snapshot.folderWritten === true)
        return mirror.lastWriteAt
          ? `Копия в папке «${name}» обновлена ${formatClockTime(mirror.lastWriteAt)}`
          : `Копия в папке «${name}» записана`;
      return `Копия в папке «${name}»: файл ещё не писался`;
    }
    if (mirror.folder.label) return `Копия в папке «${mirror.folder.label}»: доступ потерян`;
    return 'Копия в папке: не выбрана';
  })();

  const retryBrowserSave = async () => {
    if (!bookId) return;
    setRetryBusy(true);
    try {
      requestMirror(bookId, 'retry');
      await flushMirror('retry');
    } finally {
      setRetryBusy(false);
    }
  };

  return (
    <div
      data-testid="storage-status"
      className="flex flex-col gap-3 rounded-2xl border border-zinc-200/80 bg-white p-4 text-xs text-muted-foreground dark:border-zinc-800 dark:bg-zinc-900"
    >
      <div className="flex items-center gap-2">
        <ShieldCheck className="h-4 w-4 shrink-0 text-primary" />
        <h2 className="text-xs font-semibold text-zinc-800 dark:text-zinc-100">Сохранность книги</h2>
      </div>

      <div data-testid="storage-row-primary" className={STORAGE_ROW}>
        <div className="flex min-w-0 items-start gap-2">
          <HardDrive
            className={`mt-0.5 h-4 w-4 shrink-0 ${saveFailed ? 'text-danger' : 'text-primary'}`}
          />
          <span className="min-w-0 break-words">
            <strong
              data-testid="storage-save-headline"
              className={saveFailed ? 'text-danger' : 'text-zinc-700 dark:text-zinc-300'}
            >
              {saveHeadline}
            </strong>
            {!saveFailed && saveTime}
            {!saveFailed && mirror.snapshot.state === 'writing' && ' · записываю…'}
          </span>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:justify-end">
          {saveFailed ? (
            <button
              type="button"
              data-testid="storage-save-retry"
              onClick={() => void retryBrowserSave()}
              disabled={!bookId || retryBusy}
              className={ACTION_BUTTON}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${retryBusy ? 'animate-spin' : ''}`} />
              Повторить сохранение
            </button>
          ) : null}
          <button
            type="button"
            data-testid="storage-details-toggle"
            aria-expanded={detailsOpen}
            onClick={() => setDetailsOpen(value => !value)}
            className="inline-flex shrink-0 items-center gap-1 rounded-full px-1 text-2xs font-medium text-muted-foreground transition-colors hover:text-primary"
          >
            <Info className="h-3.5 w-3.5" />
            Подробности хранилища
            <ChevronDown
              className={`h-3 w-3 transition-transform ${detailsOpen ? 'rotate-180' : ''}`}
            />
          </button>
        </div>
      </div>

      {saveFailed && mirror.snapshot.error ? (
        <p
          role="alert"
          data-testid="storage-save-error"
          className="rounded-xl bg-danger/10 px-3 py-2 text-2xs leading-snug text-danger"
        >
          {mirror.snapshot.error}. Текст остаётся в памяти вкладки; нажмите «Повторить сохранение» или
          выгрузите книгу через «Сохранить в файл».
        </p>
      ) : null}

      <div className="flex flex-col gap-2 border-t border-zinc-200/70 pt-3 dark:border-zinc-800">
        <div data-testid="storage-row-mirror" className={STORAGE_ROW}>
          <div className="flex min-w-0 items-start gap-2">
            <FolderSync
              className={`mt-0.5 h-4 w-4 shrink-0 ${disk.tone === 'error' ? 'text-danger' : 'text-primary'}`}
            />
            <span
              data-testid="mirror-disk-status"
              title={mirrorErrorTitle(mirror.snapshot)}
              className={
                disk.tone === 'error'
                  ? 'min-w-0 break-words text-danger'
                  : 'min-w-0 break-words text-zinc-700 dark:text-zinc-300'
              }
            >
              {folderHeadline}
            </span>
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2 sm:justify-end">
            {canPickFolder && !mirror.folder.hasHandle ? (
              <button
                type="button"
                data-testid="mirror-choose-folder"
                onClick={() => void mirror.chooseFolder()}
                disabled={mirror.pickerBusy}
                aria-busy={mirror.pickerBusy || undefined}
                className={ACTION_BUTTON}
              >
                <FolderPlus className="h-3.5 w-3.5" />
                Выбрать папку…
              </button>
            ) : null}
            {canPickFolder && mirror.folder.hasHandle ? (
              <button
                type="button"
                data-testid="mirror-change-folder"
                onClick={() => void mirror.changeFolder()}
                disabled={mirror.pickerBusy}
                aria-busy={mirror.pickerBusy || undefined}
                className={ACTION_BUTTON}
              >
                Выбрать другую…
              </button>
            ) : null}
            {mirror.needsPermission ? (
              <button
                type="button"
                data-testid="mirror-allow-folder"
                onClick={() => void mirror.allowFolder()}
                className={ACTION_BUTTON}
              >
                <ShieldQuestion className="h-3.5 w-3.5" />
                Разрешить доступ
              </button>
            ) : null}
            {mirror.folder.hasHandle ? (
              <button
                type="button"
                data-testid="mirror-disconnect-folder"
                onClick={() => void mirror.disconnectFolder()}
                className={ACTION_BUTTON}
              >
                <Unlink className="h-3.5 w-3.5" />
                Отключить
              </button>
            ) : null}
          </div>
        </div>

        {mirror.pickError ? (
          <p
            role="alert"
            data-testid="mirror-folder-error"
            className="break-words rounded-xl bg-amber-50 px-3 py-2 text-2xs leading-snug text-amber-800 dark:bg-amber-500/10 dark:text-amber-300"
          >
            {mirror.pickError}
          </p>
        ) : null}

        {nearQuota ? (
          <div
            role="alert"
            data-testid="storage-near-quota"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 py-2 text-2xs leading-snug text-amber-800 dark:bg-amber-500/10 dark:text-amber-300"
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <Info className="h-3.5 w-3.5 shrink-0" />
              Хранилище браузера почти заполнено. Выгрузите копию книги в файл, чтобы освободить место.
            </span>
            <button
              type="button"
              data-testid="storage-open-export"
              onClick={() => emitAppCommand({ type: 'open-transfer', tab: 'export' })}
              className={ACTION_BUTTON}
            >
              Сохранить в файл…
            </button>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 text-2xs">
          <div className="flex min-w-0 items-center gap-2">
            <History className="h-3.5 w-3.5 shrink-0 text-zinc-400 dark:text-muted-foreground" />
            <span
              data-testid="mirror-ring-history"
              className="min-w-0 break-words"
              title={mirror.ring.lastAt ? formatAbsoluteDateTime(mirror.ring.lastAt) : undefined}
            >
              {ringHistoryLabel(mirror.ring).replace(/^История копий:/, 'Резервные копии:')}
            </span>
          </div>
        </div>

        {detailsOpen && (
          <div
            data-testid="storage-details"
            className="space-y-2.5 rounded-xl bg-zinc-50 p-3 dark:bg-zinc-800/40"
          >
            <p
              data-testid="storage-app-bytes"
              className="break-words text-2xs leading-relaxed"
              title={`Браузер оценивает весь origin: ${formatBytes(usedBytes)}. Индикатор считает только данные Орихалка.`}
            >
              Данные приложения: {formatBytes(appBytes)}
              {quotaBytes !== undefined ? ` из ${formatBytes(quotaBytes)}` : ''} · занято{' '}
              {formatPercent(ratio)}
              {status.backend ? ` · ${BACKEND_LABELS[status.backend] ?? status.backend}` : ''}
              {' · '}
              {countLabel(bookCount, ['книга', 'книги', 'книг'])} ·{' '}
              {countLabel(storyCount, ['рассказ', 'рассказа', 'рассказов'])}
            </p>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="copy-location-toggle"
                aria-expanded={showCopyLocation}
                onClick={() => setShowCopyLocation(value => !value)}
                className="inline-flex shrink-0 items-center gap-1 rounded-full text-2xs font-medium text-muted-foreground transition-colors hover:text-primary"
              >
                <Info className="h-3.5 w-3.5" />
                Где лежит копия
                <ChevronDown
                  className={`h-3 w-3 transition-transform ${showCopyLocation ? 'rotate-180' : ''}`}
                />
              </button>
            </div>

            {showCopyLocation && (
              <div className="flex flex-col gap-1.5">
                <p
                  data-testid="copy-location-detail"
                  className="break-words rounded-xl bg-white px-3 py-2 text-2xs leading-relaxed text-zinc-600 dark:bg-zinc-900/60 dark:text-zinc-300"
                >
                  {disk.detail}
                </p>
                <p
                  data-testid="mirror-env"
                  className="break-words px-1 text-2xs leading-snug text-muted-foreground"
                >
                  {mirrorEnvDetail(mirror.env)}
                </p>
              </div>
            )}

            <StorageBreakdownPanel />
          </div>
        )}
      </div>
    </div>
  );
};
