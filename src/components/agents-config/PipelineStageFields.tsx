import React from 'react';
import { Bot, type LucideIcon } from 'lucide-react';
import { PipelineStageKind, StageMode } from '../../types/pipeline';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';
import { Label } from '../ui/label';
import { cn } from '@/lib/utils';
import { KIND_META, KIND_OPTIONS, MODE_META, MODE_OPTIONS } from './stageModeMeta';

/**
 * Поля карточки этапа — один ряд на все пять полей.
 *
 * Причина разъезда подписей была в разных внутренних отступах: одни поля
 * начинались с паддинга, другие — с иконки. Здесь лечится не подгонкой `pl`, а
 * единым ведущим слотом: у каждого поля слева иконка 14px и `gap-1.5`, поэтому
 * текст значения всегда начинается с одной и той же точки.
 */

/** Общие классы триггера: высота, радиус, кегль и ведущий слот — одни на всех. */
export const FIELD_TRIGGER = 'h-8 gap-1.5 rounded-lg text-xs';

/**
 * Одна сетка на «Что делает / Куда идёт» и подвал карточки: левое ребро и
 * шаг колонок не расходятся, а на узком окне обе строки становятся стеком.
 */
export const STAGE_TWO_COLUMNS = 'grid min-w-0 grid-cols-1 gap-x-3 gap-y-2 sm:grid-cols-2';

/** Ведущий слот поля: фиксированный размер, поэтому подписи не «плавают». */
export const LeadIcon: React.FC<{ icon: LucideIcon; className?: string }> = ({
  icon: Icon,
  className,
}) => (
  <Icon
    aria-hidden="true"
    className={cn('h-3.5 w-3.5 shrink-0', className)}
  />
);

/** Подпись поля: одинаковая во всех ячейках, поэтому ряд выровнен по высоте. */
export const StageField: React.FC<{ label: string; children: React.ReactNode }> = ({
  label,
  children,
}) => (
  <div className="space-y-1">
    <Label className="text-2xs uppercase tracking-wider text-muted-foreground">{label}</Label>
    {children}
  </div>
);

export interface AgentOption {
  id: string;
  name: string;
  builtIn: boolean;
}

/** Поле «Агент»: слева `Bot`, значение — имя агента. */
export const AgentField: React.FC<{
  value: string;
  options: AgentOption[];
  /** Встроенный пресет только читают: поле показывает значение, но не меняет. */
  disabled?: boolean;
  onChange: (agentId: string) => void;
}> = ({ value, options, disabled = false, onChange }) => (
  <StageField label="Агент">
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger data-testid="stage-field-agent" className={FIELD_TRIGGER}>
        <LeadIcon icon={Bot} />
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="rounded-xl">
        {options.map(agent => (
          <SelectItem key={agent.id} value={agent.id}>
            {agent.name}
            {agent.builtIn ? '' : ' (свой)'}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  </StageField>
);

/** Поле «Тип»: слева иконка типа этапа, подпись — из общего реестра. */
export const KindField: React.FC<{
  value: PipelineStageKind;
  disabled?: boolean;
  onChange: (kind: PipelineStageKind) => void;
}> = ({ value, disabled = false, onChange }) => {
  const meta = KIND_META[value];
  return (
    <StageField label="Тип">
      <Select
        value={value}
        onValueChange={next => onChange(next as PipelineStageKind)}
        disabled={disabled}
      >
        <SelectTrigger data-testid="stage-field-kind" className={FIELD_TRIGGER}>
          <LeadIcon icon={meta.icon} className="text-primary dark:text-primary" />
          {/* Значение печатается подписью, а не выбранным пунктом списка: в
              закрытом триггере не остаётся второй иконки и подсказки пункта. */}
          <SelectValue>{meta.label}</SelectValue>
        </SelectTrigger>
        <SelectContent className="rounded-xl">
          {KIND_OPTIONS.map(kind => {
            const item = KIND_META[kind];
            return (
              <SelectItem key={kind} value={kind}>
                <span className="flex items-center gap-2">
                  <LeadIcon icon={item.icon} className="text-primary dark:text-primary" />
                  <span className="font-medium">{item.label}</span>
                </span>
              </SelectItem>
            );
          })}
        </SelectContent>
      </Select>
    </StageField>
  );
};

/**
 * Сводка встроенного этапа: две колонки вместо сетки из пяти полей.
 *
 * Встроенный пресет ничего не выбирает, поэтому «Агент», «Тип», «Режим»,
 * «Модель» и «Внешний чат» читались как пять равноправных полей с заглушками
 * «только для API». Здесь тот же факт сказан двумя ответами: **что делает**
 * этап и **куда идёт** (маршрут или чат).
 */
export const StageSummaryColumns: React.FC<{ doing: string; route: string }> = ({
  doing,
  route,
}) => (
  <div className={cn('mt-2.5', STAGE_TWO_COLUMNS)}>
    <StageField label="Что делает">
      <span className="block min-w-0 break-words text-xs leading-snug text-zinc-700 dark:text-zinc-200">
        {doing}
      </span>
    </StageField>
    <StageField label="Куда идёт">
      <span className="block min-w-0 break-words text-xs leading-snug text-zinc-700 dark:text-zinc-200">
        {route}
      </span>
    </StageField>
  </div>
);

/** Поле «Режим»: иконка режима слева, подпись и подсказка — из `MODE_META`. */
export const ModeField: React.FC<{
  value: StageMode;
  disabled?: boolean;
  onChange: (mode: StageMode) => void;
}> = ({ value, disabled = false, onChange }) => {
  const meta = MODE_META[value];
  return (
    <StageField label="Режим">
      <Select
        value={value}
        onValueChange={next => onChange(next as StageMode)}
        disabled={disabled}
      >
        <SelectTrigger data-testid="stage-field-mode" className={FIELD_TRIGGER}>
          <LeadIcon icon={meta.icon} className={meta.color} />
          <SelectValue>{meta.label}</SelectValue>
        </SelectTrigger>
        <SelectContent className="rounded-xl">
          {MODE_OPTIONS.map(mode => {
            const item = MODE_META[mode];
            return (
              <SelectItem key={mode} value={mode} className="text-xs">
                <span className="flex items-center gap-2">
                  <LeadIcon icon={item.icon} className={item.color} />
                  <span className="font-medium">{item.label}</span>
                  <span className="text-2xs text-muted-foreground">{item.hint}</span>
                </span>
              </SelectItem>
            );
          })}
        </SelectContent>
      </Select>
    </StageField>
  );
};
