import React from 'react';
import { useSettingsStore, type DefaultStageChannel } from '../../stores/useSettingsStore';
import { SegmentedControl } from '../ui/segmented-control';

/** Канал по умолчанию: куда идут новые этапы и служебные агенты. */
const DEFAULT_CHANNEL_OPTIONS: Array<{ id: DefaultStageChannel; label: string }> = [
  { id: 'api', label: 'API' },
  { id: 'external', label: 'Внешний чат' },
];

/**
 * Один глобальный выбор канала — отсюда стартуют новые этапы, мастер книги и
 * служебные агенты.
 *
 * Уже настроенные этапы книг не перезаписываются: их режим правится в карточке
 * этапа, поэтому плашка и говорит об этом прямо, а не оставляет догадку.
 */
export const PipelineDefaultChannel: React.FC = () => {
  const defaultChannel = useSettingsStore(s => s.defaultStageChannel);
  const setDefaultChannel = useSettingsStore(s => s.setDefaultStageChannel);

  return (
    <section
      data-testid="pipelines-default-channel"
      className="space-y-1.5 rounded-xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900"
    >
      <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-100">
        Канал по умолчанию
      </span>
      <p className="text-2xs leading-snug text-muted-foreground">
        Куда идут новые этапы, мастер книги и служебные агенты.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl
          value={defaultChannel}
          onChange={setDefaultChannel}
          ariaLabel="Канал обращения по умолчанию"
          size="sm"
          options={DEFAULT_CHANNEL_OPTIONS}
        />
        <span className="text-2xs leading-snug text-muted-foreground">
          Уже настроенные этапы книг не меняются.
        </span>
      </div>
    </section>
  );
};
