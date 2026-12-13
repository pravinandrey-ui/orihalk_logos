import React, { useEffect, useState } from 'react';
import { ArrowUpRight, Download } from 'lucide-react';
import { Button } from '../ui/button';
import { APP_VERSION } from '../../data/appReleases';
import { useUpdateStore } from '../../stores/useUpdateStore';
import { BRAND } from '../../utils/brand';
import { isDesktopRuntime } from '../../utils/platform';
import { LOCAL_APP_URL } from '../../utils/launcher';
import {
  canPromptInstall,
  isStandalone,
  justInstalled,
  promptInstall,
  subscribeInstallPrompt,
} from '../../utils/pwa/installPrompt';

/**
 * Установка приложения — блок **внутри** карточки «Обновления приложения».
 *
 * Отдельной секции «Приложение на этом устройстве» больше нет: установка и
 * обновление отвечают на один вопрос «какая это сборка и как её держать свежей»,
 * и две рамки для одного вопроса читались как два разных предмета. У блока нет
 * своего бордера — только волосяной разделитель сверху, как требует правило
 * «одна рамка на карточку».
 *
 * Состояний четыре, и все честные:
 *  - **браузер**: кнопка активна, только если Chrome/Edge действительно прислал
 *    `beforeinstallprompt`; иначе — подсказка по платформе;
 *  - **установлено**: «Установлено · версия X», кнопки установки нет;
 *  - **локальный запуск**: приложение открывается по адресу, на котором его
 *    ставили (`http://localhost:32103`) — это сказано, иначе смена порта
 *    выглядит как «приложение сломалось»;
 *  - **настольная сборка**: «Настольная сборка · версия X» — установщик уже
 *    стоит, `beforeinstallprompt` в Electron не приходит, поэтому ни кнопки
 *    установки, ни браузерной подсказки нет. Ссылка на релиз остаётся.
 *
 * Логика установки не менялась (`utils/pwa/installPrompt`, ключ `updates`),
 * переехало только место показа.
 */
function platformHint(): string {
  if (typeof navigator === 'undefined') {
    return 'Установка доступна в меню браузера.';
  }
  const ua = navigator.userAgent;
  const ios =
    /iPad|iPhone|iPod/.test(ua) ||
    (/Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1);
  if (ios) return 'Safari на iOS: «Поделиться» → «На экран „Домой“».';
  if (/firefox|fxios/i.test(ua)) {
    return 'Firefox не устанавливает веб-приложения: создайте ярлык на сайте вручную или откройте приложение в Chrome.';
  }
  if (/^((?!chrome|android|crios|edg).)*safari/i.test(ua)) {
    return 'Safari: «Файл» → «Добавить в Dock».';
  }
  return 'Chrome и Edge: иконка установки в адресной строке или меню ⋮ → «Установить».';
}

export const InstallAppBlock: React.FC = () => {
  const storedInstalled = useUpdateStore(state => state.installed);
  const markInstalled = useUpdateStore(state => state.markInstalled);
  // В Electron PWA-установка не имеет смысла: приложение уже установлено оболочкой.
  const desktop = isDesktopRuntime();
  const [promptReady, setPromptReady] = useState(() => canPromptInstall());
  const [installed, setInstalled] = useState(() => desktop || storedInstalled || isStandalone());

  useEffect(() => {
    if (desktop) return;
    return subscribeInstallPrompt(() => {
      const justDone = justInstalled();
      setPromptReady(canPromptInstall());
      setInstalled(prev => prev || justDone || isStandalone());
      if (justDone) markInstalled();
    });
  }, [desktop, markInstalled]);

  const handleInstall = async () => {
    const outcome = await promptInstall();
    if (outcome === 'unavailable') {
      setPromptReady(false);
      return;
    }
    setPromptReady(canPromptInstall());
    if (outcome === 'accepted') {
      setInstalled(true);
      markInstalled();
    }
  };

  const statusText = desktop
    ? `Настольная сборка · версия ${APP_VERSION}`
    : installed
      ? `Установлено · ${APP_VERSION}`
      : 'В браузере';

  return (
    <div
      data-testid="install-app-block"
      className="mt-4 border-t border-zinc-200/80 pt-3 dark:border-zinc-800"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-xs font-semibold text-zinc-800 dark:text-zinc-100">
            {installed || desktop ? 'Приложение на этом устройстве' : 'Установить приложение'}
          </h3>
          <p
            className="mt-0.5 break-words text-2xs leading-relaxed text-muted-foreground"
            data-testid="install-app-status"
          >
            {statusText}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!installed && !desktop && (
            <Button
              variant="outline"
              size="sm"
              data-testid="install-app-button"
              onClick={() => void handleInstall()}
              disabled={!promptReady}
            >
              <Download />
              Установить приложение
            </Button>
          )}
          <Button variant="outline" size="sm" asChild data-testid="install-app-releases">
            <a href={BRAND.links.releases} target="_blank" rel="noreferrer">
              <ArrowUpRight />
              Скачать сборку
            </a>
          </Button>
        </div>
      </div>

      {!installed && !promptReady && !desktop && (
        <p
          className="mt-2 break-words text-2xs leading-relaxed text-muted-foreground"
          data-testid="install-app-hint"
        >
          {platformHint()}
        </p>
      )}

      {/* Локальный запуск: установленная копия привязана к origin. Смена порта —
          это не «мелкая деталь», а причина, по которой приложение не откроется. */}
      {installed && !desktop && (
        <p
          className="mt-2 break-words text-2xs leading-relaxed text-muted-foreground"
          data-testid="install-app-origin-hint"
        >
          Установленное приложение открывается по адресу, на котором ставилось: {LOCAL_APP_URL}.
          Если лаунчер поднял сервер на резервном порту (32123 занят), эта копия не откроется —
          вернитесь на 32103 или поставьте приложение заново с нового порта.
        </p>
      )}
    </div>
  );
};
