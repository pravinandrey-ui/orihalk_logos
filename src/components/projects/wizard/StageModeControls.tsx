import type { FC } from 'react';
import { StageMode } from '../../../types/pipeline';
import { DEFAULT_EXTERNAL_CHAT_ID } from '../../../data/externalChats';
import { Label } from '../../ui/label';
import { SegmentedControl } from '../../ui/segmented-control';
import { ExternalChatSelect } from '../../external/ExternalChatSelect';
import { cn } from '@/lib/utils';
import { MODE_META, MODE_OPTIONS } from '../../agents-config/stageModeMeta';

/**
 * Компактный индикатор режима этапа (цвета — из общего реестра `MODE_META`).
 * Живёт рядом с селекторами режима: чип и подписи не могут разъехаться.
 */
export const ModeChip: FC<{ mode: StageMode }> = ({ mode }) => {
  const meta = MODE_META[mode];
  const Icon = meta.icon;
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-2xs font-semibold',
        meta.chip
      )}
    >
      <Icon className="h-3.5 w-3.5" />
      {meta.label}
    </span>
  );
};

interface StageModeControlsProps {
  /** Текущий режим этапа. */
  mode: StageMode;
  onModeChange: (mode: StageMode) => void;
  /** id внешнего чата (значим только при режиме ≠ `api`). */
  chatId: string | undefined;
  onChatChange: (chatId: string) => void;
  /** Агент этапа — по нему сортируются рекомендованные чаты. */
  agentId?: string;
  className?: string;
}

/**
 * Пара контролов «Режим» + «Внешний чат» для строки этапа. Один общий подкомпонент
 * для встроенных этапов мастера и своих агентов, чтобы разметка не расходилась.
 * Селект чата активен только для не-API режимов и показывает два рекомендованных
 * чата с кнопкой «Показать все (N)» — как в диалоге внешнего чата.
 *
 * Иконки, подписи и цвета режимов приходят из `agents-config/stageModeMeta`: это
 * тот же реестр, что у поля «Режим» в конструкторе пайплайнов.
 */
export const StageModeControls: FC<StageModeControlsProps> = ({
  mode,
  onModeChange,
  chatId,
  onChatChange,
  agentId,
  className,
}) => {
  const isExternal = mode !== 'api';

  return (
    <div className={cn('grid grid-cols-1 gap-2 sm:grid-cols-2', className)}>
      <div className="space-y-1">
        <Label className="text-2xs uppercase tracking-wider text-muted-foreground">Режим</Label>
        {/* Три режима — это выбор одного из трёх, а не список: `SegmentedControl`. */}
        <SegmentedControl
          value={mode}
          onChange={onModeChange}
          ariaLabel="Режим этапа"
          size="sm"
          fill
          options={MODE_OPTIONS.map(option => {
            const meta = MODE_META[option];
            const Icon = meta.icon;
            return {
              id: option,
              label: meta.label,
              icon: <Icon className={cn('h-3.5 w-3.5', meta.color)} />,
              title: meta.hint,
            };
          })}
        />
      </div>

      {/* Чат нужен только не-API режиму: в карточке этапа лишняя строка
          «только для внешнего режима» съедала высоту без пользы. */}
      {isExternal && (
        <div className="space-y-1">
          <Label className="text-2xs uppercase tracking-wider text-muted-foreground">
            Внешний чат
          </Label>
          <ExternalChatSelect
            value={chatId ?? DEFAULT_EXTERNAL_CHAT_ID}
            onValueChange={onChatChange}
            agentId={agentId}
            title="Чаты для этапа"
          />
        </div>
      )}
    </div>
  );
};
