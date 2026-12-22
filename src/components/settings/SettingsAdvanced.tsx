import React, { useState } from 'react';
import { AgentManager } from '../agents-config/AgentManager';
import type { DetailsTab } from '../../utils/commandBus';
import type { PromptWorkshopRequest } from '../../types/promptWorkshop';
import { Switch } from '../ui/switch';
import { getExportVariants, setExportVariants } from '../../utils/uiPrefs';

/**
 * «Для опытных» внутри «Настроек»: помощники, сценарии работы,
 * промпт-мастерская и библиотека живут здесь, а не отдельной вкладкой в шапке.
 * Внутри — прежний `AgentManager`, без второй большой шапки раздела.
 */
export const SettingsAdvanced: React.FC<{
  initialTab?: DetailsTab | null;
  workshopRequest?: PromptWorkshopRequest | null;
  onWorkshopRequestHandled?: () => void;
}> = ({ initialTab, workshopRequest, onWorkshopRequestHandled }) => {
  const [variants, setVariants] = useState(() => getExportVariants());
  return (
    <div className="min-w-0 space-y-4" data-testid="settings-advanced">
      <div className="rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <label className="flex cursor-pointer items-start gap-2.5 text-xs text-zinc-600 dark:text-zinc-300">
          <Switch
            checked={variants}
            onCheckedChange={value => {
              setVariants(value);
              setExportVariants(value);
            }}
            data-testid="settings-export-variants"
            className="mt-0.5"
          />
          <span className="min-w-0">
            <span className="block text-xs font-semibold text-foreground">
              Выгружать вариантные главы
            </span>
            <span className="mt-0.5 block text-2xs leading-relaxed text-muted-foreground">
              По умолчанию рукопись выгружается основной линией: одна история, один финал.
              Включите, если собираете черновик веток.
            </span>
          </span>
        </label>
      </div>
      <AgentManager
        embedded
        initialTab={initialTab ?? undefined}
        workshopRequest={workshopRequest}
        onWorkshopRequestHandled={onWorkshopRequestHandled}
      />
    </div>
  );
};
