import React, { useState } from 'react';
import {
  ChevronDown,
  FolderPlus,
  FolderSync,
  HardDrive,
  History,
  Info,
  ShieldQuestion,
  Unlink,
} from 'lucide-react';
import type { StorageStatus } from '../../utils/storage';
import { formatBytes, formatPercent } from '../../utils/bytes';
import { countLabel } from '../../utils/pluralize';
import { formatAbsoluteDateTime } from '../../utils/time';
import { useMirrorStatus } from '../../hooks/useMirrorStatus';
import {
  BACKEND_LABELS,
  mirrorDiskLabel,
  mirrorEnvDetail,
  mirrorErrorTitle,
  ringHistoryLabel,
} from '../../utils/storage/mirrorLabels';
import { StorageBreakdownPanel } from './StorageBreakdownPanel';

/**
 * Плашка «Локальное хранилище» на списке книг.
 *
 * Вынесена из `ProjectManager.tsx` отдельным компонентом: список книг уже в
 * allowlist бюджета файла, а плашка — самостоятельная единица чтения (сколько
 * занято, где и сколько осталось).
 *
 * Единицы — `formatBytes`/`formatPercent` из `utils/bytes.ts`: «2,6 МБ из
 * 476 ГБ · занято 0,001 %» вместо «2663 КБ из 487357 МБ». Источник — байты из
 * `navigator.storage.estimate()`; КБ-поля статуса остаются фолбэком для
 * бэкендов без оценки.
 *
 * Вторая строка — «Сохранение рукописи»: зеркало рукописи (OPFS всегда, папка
 * автора там, где браузер умеет). Обе части строки называются отдельно — «в
 * браузере (OPFS)» и «папка «…»», — потому что это два независимых обещания.
 * Автоматических скачиваний файлов нет: браузер заблокировал бы пачку загрузок,
 * поэтому ручная выгрузка остаётся в «Импорте и экспорте».
 */

export interface StorageStatusBarProps {
  status: StorageStatus;
  bookCount: number;
  storyCount: number;
  /** Книга, для которой показываем историю копий. */
  bookId?: string | null;
}

const ACTION_BUTTON =
  'inline-flex shrink-0 items-center gap-1.5 rounded-full border border-zinc-200 px-2.5 py-1 text-2xs font-medium text-zinc-600 transition-colors hover:border-primary/40 hover:text-primary disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-zinc-200 disabled:hover:text-zinc-600 dark:border-zinc-700 dark:text-zinc-300 dark:hover:border-primary/40';

/**
 * Две колонки плашки: левая забирает всё свободное место и переносит длинный
 * текст, справа — ровно столько, сколько нужно подписям и кнопкам. На узком
 * окне сетка схлопывается в стек, поэтому правая часть уезжает под левую, а не
 * наезжает на неё.
 */
const STORAGE_ROW = 'grid grid-cols-1 items-start gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-3';

const TONE_CLASS: Record<string, string> = {
  ok: 'text-zinc-700 dark:text-zinc-300',
  pending: 'text-amber-700 dark:text-amber-400',
  error: 'text-danger',
};

export const StorageStatusBar: React.FC<StorageStatusBarProps> = ({
  status,
  bookCount,
  storyCount,
  bookId = null,
}) => {
  const usedBytes = status.usedBytes ?? status.usedKb * 1024;
  /**
   * Индикатор показывает **данные приложения**, а не весь origin.
   *
   * Почему: `navigator.storage.estimate()` считает весь origin — чужие ключи,
   * сервис-воркеры, кэши картинок. Автор видел «324 КБ», открывал книгу на
   * 40 КБ и не понимал, что занимает остальное. Сумма наших записей — это ровно
   * то, что он может уменьшить сам. Оценка origin остаётся в подсказке.
   */
  const appBytes = status.appBytes ?? usedBytes;
  const quotaBytes =
    status.quotaBytes ?? (status.quotaKb !== undefined ? status.quotaKb * 1024 : undefined);
  // Доля считается из байтов; без квоты остаётся доля от исторической нормы 5 МБ.
  const ratio =
    quotaBytes && quotaBytes > 0
      ? usedBytes / quotaBytes
      : Math.max(0, 100 - status.availablePercent) / 100;

  const [showCopyLocation, setShowCopyLocation] = useState(false);
  const mirror = useMirrorStatus(bookId);
  // Папку можно выбрать только там, где есть `showDirectoryPicker` (Chromium).
  // Нет API — кнопки нет, а причина и следующий шаг названы в самой строке
  // состояния.
  const canPickFolder = mirror.support.directoryPicker;
  const disk = mirrorDiskLabel({
    support: mirror.support,
    state: mirror.snapshot.state,
    // Время берётся с диска, когда очередь ещё ничего не записала в этой сессии:
    // иначе «ещё не записано» переживало бы перезагрузку при живом файле.
    lastSyncedAt: mirror.lastWriteAt,
    folderLabel: mirror.folder.label,
    hasFolder: mirror.folder.hasHandle,
    needsPermission: mirror.needsPermission,
    folderWritten: mirror.snapshot.folderWritten,
    folderConflict: mirror.snapshot.folderConflict,
  });

  return (
    <div
      data-testid="storage-status"
      className="flex flex-col gap-3 rounded-2xl border border-zinc-200/80 bg-white p-4 text-xs text-muted-foreground dark:border-zinc-800 dark:bg-zinc-900"
    >
      <div data-testid="storage-row-primary" className={STORAGE_ROW}>
        <div className="flex min-w-0 items-start gap-2">
          <HardDrive className="mt-0.5 w-4 h-4 shrink-0 text-primary" />
          <span
            data-testid="storage-app-bytes"
            className="min-w-0 break-words"
            // Подсказка отвечает на «а почему в браузере больше?»: это две разные
            // цифры, и обе честные.
            title={`Браузер оценивает весь origin: ${formatBytes(usedBytes)}. Индикатор считает только данные Орихалка.`}
          >
            Локальное хранилище:{' '}
            <strong className="text-zinc-700 dark:text-zinc-300">{formatBytes(appBytes)}</strong>{' '}
            данных приложения
            {quotaBytes !== undefined ? (
              <>
                {' '}
                из{' '}
                <strong className="text-zinc-700 dark:text-zinc-300">
                  {formatBytes(quotaBytes)}
                </strong>{' '}
                доступных браузером
              </>
            ) : (
              ' по оценке записей'
            )}
            {status.backend ? (
              <>
                {' '}
                ·{' '}
                <span className="text-muted-foreground dark:text-muted-foreground">
                  {BACKEND_LABELS[status.backend] ?? status.backend}
                </span>
              </>
            ) : null}
            {' '}· занято {formatPercent(ratio)}
          </span>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-2xs sm:justify-end">
          <span className="min-w-0 break-words">
            В базе: {countLabel(bookCount, ['книга', 'книги', 'книг'])} ·{' '}
            {countLabel(storyCount, ['рассказ', 'рассказа', 'рассказов'])}
          </span>
          <span className="shrink-0 text-zinc-300 dark:text-zinc-700">•</span>
          <span className="min-w-0 break-words">Данные хранятся в браузере</span>
        </div>
      </div>

      <div className="flex flex-col gap-2 border-t border-zinc-200/70 pt-3 dark:border-zinc-800">
        <div data-testid="storage-row-mirror" className={STORAGE_ROW}>
          <div className="flex min-w-0 items-start gap-2">
            <FolderSync className="mt-0.5 w-4 h-4 shrink-0 text-primary" />
            <span className="min-w-0 break-words">
              Сохранение рукописи:{' '}
              <strong
                data-testid="mirror-disk-status"
                title={mirrorErrorTitle(mirror.snapshot)}
                className={TONE_CLASS[disk.tone]}
              >
                {disk.text}
              </strong>
            </span>
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2 sm:justify-end">
            {canPickFolder && !mirror.folder.hasHandle ? (
              // Пока диалог открыт, кнопка выключена: второй вызов отменил бы
              // первый, и выбранная папка потерялась бы вместе с отменой.
              <button
                type="button"
                data-testid="mirror-choose-folder"
                onClick={() => void mirror.chooseFolder()}
                disabled={mirror.pickerBusy}
                aria-busy={mirror.pickerBusy || undefined}
                className={ACTION_BUTTON}
              >
                <FolderPlus className="w-3.5 h-3.5" />
                Выбрать папку…
              </button>
            ) : null}
            {/* Перевыбор без «Отключить»: старый handle не должен запирать папку.
                Кнопка текстовая, без иконки, — глиф уже стоит у «Выбрать папку…». */}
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
                <ShieldQuestion className="w-3.5 h-3.5" />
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
                <Unlink className="w-3.5 h-3.5" />
                Отключить
              </button>
            ) : null}
          </div>
        </div>

        {/* Отказ выбора папки — инлайном: место ответа там же, где кнопка. */}
        {mirror.pickError ? (
          <p
            role="alert"
            data-testid="mirror-folder-error"
            className="break-words rounded-xl bg-amber-50 px-3 py-2 text-2xs leading-snug text-amber-800 dark:bg-amber-500/10 dark:text-amber-300"
          >
            {mirror.pickError}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 text-2xs">
          <div className="flex min-w-0 items-center gap-2">
            <History className="w-3.5 h-3.5 shrink-0 text-zinc-400 dark:text-muted-foreground" />
            <span
              data-testid="mirror-ring-history"
              className="min-w-0 break-words"
              title={
                mirror.ring.lastAt ? formatAbsoluteDateTime(mirror.ring.lastAt) : undefined
              }
            >
              {ringHistoryLabel(mirror.ring)}
            </span>
          </div>
          {/* «OPFS» и «папка» ничего не говорят о том, где искать файл. Подсказка
              отвечает на вопрос целиком и не занимает места, пока её не спросили. */}
          <button
            type="button"
            data-testid="copy-location-toggle"
            aria-expanded={showCopyLocation}
            onClick={() => setShowCopyLocation(value => !value)}
            className="inline-flex shrink-0 items-center gap-1 rounded-full px-1 text-2xs font-medium text-muted-foreground transition-colors hover:text-primary"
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
              className="break-words rounded-xl bg-zinc-50 px-3 py-2 text-2xs leading-relaxed text-zinc-600 dark:bg-zinc-800/60 dark:text-zinc-300"
            >
              {disk.detail}
            </p>
            {/* Факты окружения — ответ, а не отладка: «почему папка не
                выбирается?» решается здесь одной строкой, без консоли. */}
            <p
              data-testid="mirror-env"
              className="break-words px-3 text-2xs leading-snug text-muted-foreground dark:text-muted-foreground"
            >
              {mirrorEnvDetail(mirror.env)}
            </p>
          </div>
        )}
      </div>

      {/* «Что занимает место»: одна цифра не отвечает на вопрос «что убрать». */}
      <StorageBreakdownPanel />
    </div>
  );
};
