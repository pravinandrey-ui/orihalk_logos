import React, { useEffect, useState } from 'react';
import { ArrowUpRight, RefreshCw, RotateCw } from 'lucide-react';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Note } from '../ui/note';
import { Switch } from '../ui/switch';
import { InstallAppBlock } from './InstallAppBlock';
import { APP_VERSION } from '../../data/appReleases';
import {
  useUpdateStore,
  type WebUpdateChannelReason,
} from '../../stores/useUpdateStore';
import { useRunStore } from '../../stores/useRunStore';
import { askConfirm } from '../../utils/confirmAction';
import { BRAND } from '../../utils/brand';
import { formatAbsoluteDateTime, formatRelativeTime } from '../../utils/time';

/**
 * Причина недоступности канала — то, что автор может сделать дальше.
 *
 * Формулировки живут здесь, а не в `data/errorMessages`: это не сбой запроса,
 * а свойство сборки, и у каждой причины свой следующий шаг. Общий для всех
 * шаг — ссылка «Скачать с GitHub» под кнопками.
 */
const CHANNEL_REASON_MESSAGE: Record<WebUpdateChannelReason, string> = {
  desktop:
    'В настольной сборке обновления ставятся через меню приложения или страницу релиза: service worker здесь не нужен.',
  unsupported:
    'Канал обновления недоступен: service worker работает только в production-сборке по https или localhost.',
  'registration-failed':
    'Канал обновления недоступен: не удалось зарегистрировать service worker этой сборки.',
};

/**
 * Карточка «Обновления приложения» в «Настройки → О приложении».
 *
 * Здесь же — установка на этом устройстве (`InstallAppBlock`): «какая это
 * сборка и как её держать свежей» — один вопрос, одна рамка.
 *
 * Один статус и **два канала** — кнопки всегда видимые:
 *  - «Обновить» — service worker своей сборки: активирует ожидающий воркер и
 *    перезагружает страницу; если идёт прогон этапа, сначала спрашивает.
 *    Активна только когда воркер новой версии уже ждёт;
 *  - «Скачать с GitHub» — всегда: архив веб-сборки и исходники.
 *
 * Если канал service worker'а недоступен (разработка, статическая сборка, другой origin,
 * Electron или неудачная регистрация), карточка говорит это прямо: «готовится в
 * фоне» обещать нечего, и «Обновить» остаётся выключенной с понятной причиной.
 *
 * «Перезапустить приложение» ушло вместе с десктопной оболочкой: ставить
 * обновление за автора теперь нечему, и честнее назвать это «Обновить».
 *
 * «Позже» запоминает версию: сама она больше не всплывает, но остаётся в
 * карточке. Ошибки проверки — **инлайн** (`Note` тона `problem`): фоновая
 * проверка не имеет права показывать тост поверх рукописи.
 */
export const UpdateCard: React.FC = () => {
  const autoCheck = useUpdateStore(state => state.autoCheck);
  const setAutoCheck = useUpdateStore(state => state.setAutoCheck);
  const status = useUpdateStore(state => state.status);
  const info = useUpdateStore(state => state.info);
  const error = useUpdateStore(state => state.error);
  const progress = useUpdateStore(state => state.progress);
  const lastCheckAt = useUpdateStore(state => state.lastCheckAt);
  const skippedVersion = useUpdateStore(state => state.skippedVersion);
  const webReady = useUpdateStore(state => state.webReady);
  const webChannel = useUpdateStore(state => state.webChannel);
  const refreshWebChannel = useUpdateStore(state => state.refreshWebChannel);
  const check = useUpdateStore(state => state.check);
  const apply = useUpdateStore(state => state.apply);
  const dismiss = useUpdateStore(state => state.dismiss);

  const [applying, setApplying] = useState(false);

  // Стартовая регистрация асинхронна: уточняем канал, когда карточка показана.
  // В dev/десктопе это мгновенный ответ, в prod — проверка факта регистрации.
  useEffect(() => {
    const timer = window.setTimeout(refreshWebChannel, 1000);
    return () => window.clearTimeout(timer);
  }, [refreshWebChannel]);

  const available = status === 'available' && info !== null;
  // Ждущий воркер можно применить и без опубликованного релиза: `webReady`
  // означает, что новая сборка уже лежит в service worker'е. `available` — лишь
  // «GitHub знает о более новой версии», и связывать применение с ним нельзя.
  const canApplyNow = webReady;
  // Нет канала и нет ждущего воркера — фоновая подготовка невозможна, и текст
  // «ещё готовится» был бы обманом.
  const channelBlocked = !webChannel.available && !webReady;

  const handleApply = async () => {
    // Перезагрузка посреди прогона — потеря времени и токенов: спрашиваем.
    if (useRunStore.getState().isRunning) {
      const ok = await askConfirm({
        title: 'Обновить и перезагрузить страницу?',
        description:
          'Идёт прогон этапа: перезагрузка его остановит. Текст главы и версии сохранены на устройстве.',
        confirmLabel: 'Обновить',
      });
      if (!ok) return;
    }
    setApplying(true);
    try {
      await apply();
    } finally {
      setApplying(false);
    }
  };

  const statusChip = available ? (
    <Badge variant="accent" size="sm" data-testid="update-status">
      Доступна версия {info?.version}
    </Badge>
  ) : status === 'current' ? (
    <Badge variant="success" size="sm" data-testid="update-status">
      Актуальная версия
    </Badge>
  ) : status === 'checking' ? (
    <Badge variant="muted" size="sm" data-testid="update-status">
      Проверяем…
    </Badge>
  ) : status === 'error' ? (
    <Badge variant="outline" size="sm" data-testid="update-status">
      Проверка не удалась
    </Badge>
  ) : (
    <Badge variant="outline" size="sm" data-testid="update-status">
      Проверка не выполнялась
    </Badge>
  );

  return (
    <section
      data-testid="update-card"
      className="min-w-0 rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex flex-wrap items-center gap-2 text-sm font-bold text-zinc-900 dark:text-zinc-100">
            Обновления приложения
            {statusChip}
          </h2>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Установлена{' '}
            <span data-testid="update-installed" className="tabular-nums">
              {APP_VERSION}
            </span>
            {lastCheckAt !== null && (
              <>
                {' · проверено '}
                <span title={formatAbsoluteDateTime(lastCheckAt)}>
                  {formatRelativeTime(lastCheckAt)}
                </span>
              </>
            )}
            {skippedVersion && available && info?.version === skippedVersion && ' · отложено'}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Проверить обновления"
          title="Проверить обновления"
          data-testid="update-check"
          onClick={() => void check({ force: true })}
          disabled={status === 'checking'}
        >
          <RefreshCw className={status === 'checking' ? 'animate-spin' : undefined} />
        </Button>
      </header>

      {error && (
        <Note tone="problem" className="mt-3" testId="update-error">
          {error}
        </Note>
      )}

      {available && info && info.notes.length > 0 && (
        <details
          data-testid="update-notes"
          className="mt-3 rounded-xl border border-zinc-200/80 px-3 py-2 dark:border-zinc-800"
        >
          <summary className="cursor-pointer text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            Что нового
          </summary>
          <p className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
            {info.notes}
          </p>
        </details>
      )}

      {applying && progress !== null && (
        <p className="mt-3 text-xs tabular-nums text-muted-foreground" data-testid="update-progress">
          Загрузка обновления: {progress}%
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          data-testid="update-apply"
          onClick={() => void handleApply()}
          disabled={!canApplyNow || applying}
          title={
            canApplyNow
              ? 'Применить новую версию и перезагрузить страницу'
              : channelBlocked
                ? 'Канал обновления недоступен: скачайте сборку со страницы релиза'
                : 'Новая версия ещё загружается в фоне'
          }
        >
          <RotateCw />
          Обновить
        </Button>
        <Button variant="outline" size="sm" asChild data-testid="update-download">
          <a href={info?.url ?? BRAND.links.releases} target="_blank" rel="noreferrer">
            <ArrowUpRight />
            Скачать с GitHub
          </a>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          data-testid="update-later"
          onClick={dismiss}
          disabled={!available}
        >
          Позже
        </Button>
      </div>

      {channelBlocked && webChannel.reason && (
        <Note tone="problem" className="mt-3" testId="update-channel-unavailable">
          {CHANNEL_REASON_MESSAGE[webChannel.reason]} Скачайте сборку со страницы релиза — ссылка
          «Скачать с GitHub» ниже.
        </Note>
      )}

      {available && !webReady && webChannel.available && (
        <p className="mt-2 text-2xs leading-relaxed text-muted-foreground">
          Новая версия ещё готовится в фоне: браузер скачает её сам, после чего кнопка «Обновить»
          станет активной.
        </p>
      )}

      {/* Установка живёт здесь же: отдельной карточки «Приложение на этом
          устройстве» больше нет — один вопрос, одна рамка. */}
      <InstallAppBlock />

      <label className="mt-4 flex cursor-pointer items-start justify-between gap-3 border-t border-zinc-200/80 pt-3 transition-colors dark:border-zinc-800">
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-100">
            Автоматически проверять раз в сутки
          </span>
          <span className="mt-0.5 block break-words text-2xs leading-relaxed text-muted-foreground">
            Единственный запрос, который приложение делает само: GitHub узнаёт номер последнего
            релиза. Содержимое книги не отправляется.
          </span>
        </span>
        <Switch
          checked={autoCheck}
          onCheckedChange={setAutoCheck}
          aria-label="Автоматически проверять обновления"
          data-testid="update-auto-check"
          className="mt-0.5 shrink-0"
        />
      </label>
    </section>
  );
};
