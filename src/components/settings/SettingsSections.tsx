import React from 'react';
import { ArrowDownUp, BarChart3, KeyRound, Server } from 'lucide-react';
import { Button } from '../ui/button';
import { AppVersionCard } from './AppVersionCard';
import { UpdateCard } from './UpdateCard';
import { MirrorSettingsCard } from './MirrorSettingsCard';
import { ModelDebugCard } from './ModelDebugCard';
import { SettingsAdvanced } from './SettingsAdvanced';
import { SettingsSectionShell } from './SettingsSectionShell';
import { WorkspaceCopyCard } from './WorkspaceCopyCard';
import { SyncSettingsCard } from './SyncSettingsCard';
import { ErrorLogPanel } from '../system/ErrorLogPanel';
import { ImageSettingsCard } from './ImageSettingsCard';
import { settingsAnchor } from '../../data/settingsRegistry';
import { emitAppCommand, type DetailsTab, type SettingsSection } from '../../utils/commandBus';
import type { PromptWorkshopRequest } from '../../types/promptWorkshop';
import { confirmResetSettings } from './resetSettingsAction';
import { InterfaceSection } from './InterfaceSection';
import { useInterfaceMode } from '../../hooks/useInterfaceMode';

export interface SettingsSectionsProps {
  section: SettingsSection;
  /** Якорь карточки, к которой только что перешли из поиска. */
  highlight?: string | null;
  onOpenApiSettings: () => void;
  onOpenApiStats?: () => void;
  onOpenTransfer: () => void;
  advancedTab?: DetailsTab | null;
  workshopRequest?: PromptWorkshopRequest | null;
  onWorkshopRequestHandled?: () => void;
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
  advancedTab,
  workshopRequest,
  onWorkshopRequestHandled,
}) => {
  const { allowAiConfig, showAi, showExpert } = useInterfaceMode();
  const [expertOpen, setExpertOpen] = React.useState(false);
  const expertHighlighted =
    highlight === settingsAnchor('chats') || highlight === settingsAnchor('chat-browser');
  const showExpertChats = expertOpen || expertHighlighted;
  const [serviceExpertOpen, setServiceExpertOpen] = React.useState(false);
  const serviceExpertHighlighted =
    highlight === settingsAnchor('image-provider') ||
    highlight === 'settings-card-local-models' ||
    highlight === 'settings-card-model-debug';
  const showServiceExpert = serviceExpertOpen || serviceExpertHighlighted;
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
      <InterfaceSection
        highlight={highlight}
        renderShell={shell}
        showExpertChats={showExpertChats}
        onToggleExpert={() => setExpertOpen(open => !open)}
      />
    );
  }

  if (section === 'service') {
    if (!allowAiConfig) return null;
    return (
      <div className="space-y-4">
        {shell(
          'api-keys',
          <div className="rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Подключение ИИ (необязательно)
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Чтобы писать, ИИ не нужен. Если хотите подключить помощников: выберите готовый
              профиль провайдера, вставьте ключ и проверьте связь. Воды и тонкой настройки в
              основном пути нет — только подключение и расход.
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
              {onOpenApiStats && showAi && (
                <Button
                  variant="outline"
                  onClick={onOpenApiStats}
                  data-testid="settings-open-stats"
                  className="justify-start gap-2 rounded-xl text-xs"
                >
                  <BarChart3 className="h-3.5 w-3.5 text-primary" />
                  Расход ИИ…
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
              удалить книгу можно отдельно, в разделе «Книги».
            </p>
          </div>
        )}
        {showExpert && (
        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
          <button
            type="button"
            onClick={() => setServiceExpertOpen(open => !open)}
            className="flex w-full items-center justify-between gap-2 text-left text-xs font-semibold text-foreground"
            data-testid="settings-expert-service-toggle"
          >
            <span>Экспертный режим: изображения, локальные модели и отладка</span>
            <span className="text-2xs text-muted-foreground">{showServiceExpert ? 'Скрыть' : 'Показать'}</span>
          </button>
          <p className="mt-1 text-2xs leading-relaxed text-muted-foreground">
            Нужно только для генерации иллюстраций, своего сервера моделей или отладки ответов.
            Подключение ключа и расход ИИ — выше.
          </p>
          {showServiceExpert && (
            <div className="mt-3 space-y-4">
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
              {shell('model-debug', <ModelDebugCard />)}
            </div>
          )}
        </div>
        )}
      </div>
    );
  }

  if (section === 'storage') {
    return (
      <div className="space-y-4">
        {shell('mirror', <MirrorSettingsCard />)}
        {shell('sync', <SyncSettingsCard />)}
        {shell('workspace-copy', <WorkspaceCopyCard />)}
        {/* «Импорт и экспорт» переехал сюда из «Подключения»: копия пространства
            — это та же страховка, что и зеркало, и вопрос «как сохранить»
            должен иметь один адрес. */}
        {shell(
          'transfer',
          <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <h3 className="text-sm font-bold text-foreground">Загрузка и сохранение</h3>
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
                Загрузить или сохранить…
              </Button>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (section === 'advanced') {
    if (!showExpert) return null;
    return (
      <SettingsAdvanced
        initialTab={advancedTab}
        workshopRequest={workshopRequest}
        onWorkshopRequestHandled={onWorkshopRequestHandled}
      />
    );
  }

  if (section === 'errors') {
    if (!showExpert) return null;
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
