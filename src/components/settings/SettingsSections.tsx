import React from 'react';
import { ArrowDownUp, BarChart3, KeyRound, Server } from 'lucide-react';
import { Button } from '../ui/button';
import { VolumeCountersSettings } from '../agents-config/VolumeCountersSettings';
import { AppearanceCard } from './AppearanceCard';
import { ChatOpenSettingsCard } from './ChatOpenSettingsCard';
import { ChatBrowserSettingsCard } from './ChatBrowserSettingsCard';
import { AppVersionCard } from './AppVersionCard';
import { UpdateCard } from './UpdateCard';
import { EditorSettingsCard } from './EditorSettingsCard';
import { IssueNotifyCard } from './IssueNotifyCard';
import { MirrorSettingsCard } from './MirrorSettingsCard';
import { ModelDebugCard } from './ModelDebugCard';
import { SettingsAdvanced } from './SettingsAdvanced';
import { SettingsSectionShell } from './SettingsSectionShell';
import { WorkspaceCopyCard } from './WorkspaceCopyCard';
import { ErrorLogPanel } from '../system/ErrorLogPanel';
import { ImageSettingsCard } from './ImageSettingsCard';
import { settingsAnchor } from '../../data/settingsRegistry';
import { emitAppCommand, type SettingsSection } from '../../utils/commandBus';
import { confirmResetSettings } from './resetSettingsAction';

export interface SettingsSectionsProps {
  section: SettingsSection;
  /** Якорь карточки, к которой только что перешли из поиска. */
  highlight?: string | null;
  onOpenApiSettings: () => void;
  onOpenApiStats?: () => void;
  onOpenTransfer: () => void;
}

/**
 * Содержимое активного раздела настроек.
 *
 * Показывается **только активный раздел**: длинная прокрутка исчезает — это и
 * есть основная экономия навигатора. Каждая карточка обёрнута в
 * `SettingsSectionShell`: по её якорю ходят поиск, палитра команд и e2e.
 */
export const SettingsSections: React.FC<SettingsSectionsProps> = ({
  section,
  highlight,
  onOpenApiSettings,
  onOpenApiStats,
  onOpenTransfer,
}) => {
  const shell = (anchorId: string, children: React.ReactNode) => (
    <SettingsSectionShell
      anchor={settingsAnchor(anchorId)}
      highlighted={highlight === settingsAnchor(anchorId)}
    >
      {children}
    </SettingsSectionShell>
  );

  if (section === 'interface') {
    return (
      <div className="space-y-4">
        {shell('appearance', <AppearanceCard />)}
        {shell('editor', <EditorSettingsCard />)}
        {shell('chats', <ChatOpenSettingsCard />)}
        {shell('chat-browser', <ChatBrowserSettingsCard />)}
        {shell('notify', <IssueNotifyCard />)}
        {shell('volume', <VolumeCountersSettings />)}
      </div>
    );
  }

  if (section === 'service') {
    return (
      <div className="space-y-4">
        {shell(
          'api-keys',
          <div className="rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Ключи и модели API
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Те же диалоги, что и из меню книги: провайдер, ключ, модель, таймаут и проверка связи.
            </p>
            <div className="mt-3 flex flex-col gap-2">
              <Button
                variant="outline"
                onClick={onOpenApiSettings}
                data-testid="settings-open-api"
                className="justify-start gap-2 rounded-xl text-xs"
              >
                <KeyRound className="h-3.5 w-3.5 text-primary" />
                Ключи и модели API…
              </Button>
              {onOpenApiStats && (
                <Button
                  variant="outline"
                  onClick={onOpenApiStats}
                  data-testid="settings-open-stats"
                  className="justify-start gap-2 rounded-xl text-xs"
                >
                  <BarChart3 className="h-3.5 w-3.5 text-primary" />
                  Статистика токенов…
                </Button>
              )}
              <Button
                variant="outline"
                onClick={() => void confirmResetSettings()}
                data-testid="settings-reset"
                className="justify-start gap-2 rounded-xl text-xs text-danger hover:text-danger"
              >
                Сбросить настройки…
              </Button>
            </div>
            <p className="mt-2 text-2xs leading-relaxed text-muted-foreground">
              Сброс вернёт параметры и удалит ключи API. Книги, главы и Библия останутся на месте;
              проекты удаляются отдельно, из Библиотеки.
            </p>
          </div>
        )}
        {/* Локальные модели: нативная панель открывается командой, а не внешним
            окном. Та же команда живёт в реестре — поиск ведёт сюда же. */}
        {shell('image-provider', <ImageSettingsCard />)}

        {shell(
          'local-models',
          <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <h3 className="text-sm font-bold text-foreground">Локальные модели</h3>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              Свой сервер на устройстве: адрес, список моделей и тест-чат без ключа API.
            </p>
            <div className="mt-3">
              <Button
                variant="outline"
                onClick={() => emitAppCommand({ type: 'open-local-models' })}
                data-testid="settings-open-local-models"
                className="justify-start gap-2 rounded-xl text-xs"
              >
                <Server className="h-3.5 w-3.5 text-primary" />
                Локальные модели…
              </Button>
            </div>
          </div>
        )}
        {/* Отладка моделей — тот же якорь реестра, что ищет палитра. */}
        {shell('model-debug', <ModelDebugCard />)}
      </div>
    );
  }

  if (section === 'storage') {
    return (
      <div className="space-y-4">
        {shell('mirror', <MirrorSettingsCard />)}
        {shell('workspace-copy', <WorkspaceCopyCard />)}
        {/* «Импорт и экспорт» переехал сюда из «Подключения»: копия пространства
            — это та же страховка, что и зеркало, и вопрос «как сохранить»
            должен иметь один адрес. */}
        {shell(
          'transfer',
          <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <h3 className="text-sm font-bold text-foreground">Импорт и экспорт</h3>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              Ручная копия рабочего пространства, импорт книги из файла и перенос настроек.
            </p>
            <div className="mt-3">
              <Button
                variant="outline"
                onClick={onOpenTransfer}
                data-testid="settings-open-transfer"
                className="justify-start gap-2 rounded-xl text-xs"
              >
                <ArrowDownUp className="h-3.5 w-3.5 text-primary" />
                Импорт и экспорт…
              </Button>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (section === 'advanced') return <SettingsAdvanced />;

  if (section === 'errors') {
    return <div className="space-y-4">{shell('errors', <ErrorLogPanel />)}</div>;
  }

  // «О приложении»: две карточки, а не три. Обновление и установка — один
  // вопрос «какая это сборка и как её держать свежей», поэтому кнопка установки
  // живёт внутри «Обновлений приложения»; отдельной секции `install` нет ни в
  // разметке, ни в реестре настроек.
  return (
    <div className="space-y-4">
      {shell('update', <UpdateCard />)}
      {shell('about', <AppVersionCard />)}
    </div>
  );
};
