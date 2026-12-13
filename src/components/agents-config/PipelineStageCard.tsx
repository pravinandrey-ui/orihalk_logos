import React from 'react';
import { PipelineStage } from '../../types/pipeline';
import {
  DEFAULT_EXTERNAL_CHAT_ID,
  RECOMMENDED_CHATS_COLLAPSED_COUNT,
  getExternalChat,
  getRecommendedChats,
  isChatLink,
} from '../../data/externalChats';
import { ExternalChatSelect } from '../external/ExternalChatSelect';
import { StageModelSelect } from './StageModelSelect';
import { KIND_TO_ICON, KIND_META, formatTokenEstimate } from './stageModeMeta';
import {
  AgentField,
  KindField,
  ModeField,
  StageField,
  STAGE_TWO_COLUMNS,
  StageSummaryColumns,
} from './PipelineStageFields';
import { resolveStageMode, stageMode } from '../../utils/pipelineResolve';
import { describeStageRoute, stageModelRecommendation } from '../../utils/stageModelRouting';
import { emitAppCommand } from '../../utils/commandBus';
import { usePipelineStore } from '../../stores/usePipelineStore';
import { useAgentConfigs } from '../../stores/useAgentConfigs';
import type { Book } from '../../types/book';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Checkbox } from '../ui/checkbox';
import { Badge } from '../ui/badge';
import { ChevronDown, ChevronUp, RotateCcw, Trash2, Wrench } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface PipelineStageCardProps {
  stage: PipelineStage;
  index: number;
  /** Всего этапов — для блокировки стрелок на краях. */
  total: number;
  book: Book | null;
  /** Карточка показывает, что промпт переопределён только у книги. */
  isEditingBook: boolean;
  /** Встроенный пресет: значения печатаются текстом, стрелок и «Удалить» нет. */
  readOnly?: boolean;
  onUpdate: (partial: Partial<PipelineStage>) => void;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
}

/**
 * Карточка этапа в «Пайплайнах»: номер шага, агент, тип, режим, модель, внешний чат.
 *
 * Глиф этапа не редактируется отдельно — он выводится из типа (`KIND_TO_ICON`),
 * иначе можно было собрать «Мир с пером». Заголовки колонок — только `Label`, а
 * «Настроить обёртку» живёт в футере вместе с оценкой: строка заголовка не ломает
 * высоту. Выключенный этап приглушён и называет последствие — иначе пять
 * карточек читались как пять работающих шагов.
 */
export const PipelineStageCard: React.FC<PipelineStageCardProps> = ({
  stage,
  index,
  total,
  book,
  isEditingBook,
  readOnly = false,
  onUpdate,
  onMove,
  onRemove,
}) => {
  const estimateStageCost = usePipelineStore(s => s.estimateStageCost);
  const configs = useAgentConfigs();

  const declaredMode = stageMode(stage);
  const resolvedMode = resolveStageMode(stage);
  // Оценка API-варианта: у `auto` видно «~15K → бесплатно».
  const apiEstimate = estimateStageCost({ ...stage, mode: 'api' }, book);
  const chat = getExternalChat(stage.externalChatId ?? DEFAULT_EXTERNAL_CHAT_ID);
  const recommended = getRecommendedChats(stage.agentId);
  // Служебные агенты (Архитектор книги, Адаптер промптов) не привязываются к этапам.
  const agentOptions = Object.values(configs)
    .filter(a => !a.meta)
    .sort((a, b) => (a.builtIn ? 0 : 1) - (b.builtIn ? 0 : 1))
    .map(a => ({ id: a.id, name: a.name, builtIn: a.builtIn === true }));
  const agentName = agentOptions.find(a => a.id === stage.agentId)?.name ?? stage.agentId;

  const estimateLabel =
    declaredMode === 'external'
      ? '0 → бесплатно'
      : declaredMode === 'auto'
        ? `${formatTokenEstimate(apiEstimate)} → бесплатно`
        : `${formatTokenEstimate(apiEstimate)} токенов`;

  /**
   * Два факта встроенного этапа: что он делает и куда идёт. Второй отвечает
   * маршрутом модели, внешним чатом или обоими (у `auto`), поэтому заглушек
   * «только для API» / «только для внешнего режима» больше нет.
   */
  const doingText = `${agentName} · ${KIND_META[stage.kind].label}`;
  const routeText =
    declaredMode === 'external'
      ? `Внешний · ${chat.name}`
      : declaredMode === 'auto'
        ? `Авто · API, при сбое — ${chat.name}`
        : `API · ${describeStageRoute(stage.model)}`;

  return (
    <div
      id={`pipe-stage-${stage.id}`}
      data-testid={`pipeline-stage-${stage.id}`}
      data-enabled={stage.enabled}
      role="group"
      aria-label={`Этап ${index + 1} из ${total}: ${stage.label}`}
      className={cn(
        'rounded-xl border border-zinc-200 bg-white p-3 shadow-sm transition-shadow dark:border-zinc-800 dark:bg-zinc-900',
        // Один тон приглушения на всю карточку: пунктирная рамка + пометка
        // строкой. `opacity-60` гасил и текст полей, из-за чего выключенный
        // этап читался как недоступный, а не как «не участвует в прогоне».
        !stage.enabled && 'border-dashed bg-zinc-50/70 dark:bg-zinc-900/50'
      )}
    >
      {/* Шапка — три колонки одной сетки: номер/чекбокс, подпись с пометкой
          и кнопки. Пометка «выключен» лежит внутри колонки подписи, поэтому
          начинается ровно под заголовком, а не под подобранным `pl-7`. */}
      <div
        className={cn(
          'grid min-w-0 items-start gap-2',
          readOnly
            ? 'grid-cols-[auto_minmax(0,1fr)]'
            : 'grid-cols-[auto_minmax(0,1fr)_auto]'
        )}
      >
        <div className="flex h-8 items-center gap-2">
          {/* Номер шага: этап — шаг последовательности, а не карточка свойств. */}
          <span
            aria-hidden="true"
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-zinc-100 font-mono text-2xs text-muted-foreground dark:bg-zinc-800"
          >
            {index + 1}
          </span>
          {!readOnly && (
            <Checkbox
              checked={stage.enabled}
              onCheckedChange={v => onUpdate({ enabled: v === true })}
              aria-label={`Этап «${stage.label}» включён`}
              className="shrink-0"
            />
          )}
        </div>
        <div className="min-w-0">
          {readOnly ? (
            <span className="flex h-8 min-w-0 items-center break-words text-xs font-semibold text-zinc-800 dark:text-zinc-100">
              {stage.label}
            </span>
          ) : (
            <Input
              value={stage.label}
              onChange={e => onUpdate({ label: e.target.value })}
              className="h-8 w-full min-w-0 rounded-lg text-xs"
              placeholder="Подпись этапа"
              aria-label="Подпись этапа"
            />
          )}
          {!stage.enabled && (
            <p className="mt-1 break-words text-2xs leading-snug text-muted-foreground">
              Этап выключен — в прогоне не участвует
            </p>
          )}
        </div>
        {/* Стрелки и удаление у встроенного пресета не рендерятся: неактивная
            кнопка «в никуда» обещает действие, которого нет. */}
        {!readOnly && (
          <div className="flex h-8 shrink-0 items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Выше"
              onClick={() => onMove(-1)}
              disabled={index === 0}
              className="h-7 w-7 rounded-lg"
            >
              <ChevronUp className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Ниже"
              onClick={() => onMove(1)}
              disabled={index === total - 1}
              className="h-7 w-7 rounded-lg"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Удалить этап"
              onClick={onRemove}
              className="h-7 w-7 rounded-lg text-muted-foreground hover:text-danger"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </div>

      {stage.systemPromptOverride && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {/* Подпись говорит всё: иконка рядом с ней была бы вторым тем же текстом. */}
          <Badge variant="info" size="sm">
            Адаптирован под книгу
          </Badge>
          {!isEditingBook && (
            <span className="text-2xs text-muted-foreground">переопределение пресета</span>
          )}
          <Button
            size="sm"
            variant="ghost"
            disabled={readOnly}
            onClick={() => onUpdate({ systemPromptOverride: undefined })}
            className="h-6 gap-1 rounded-lg px-2 text-2xs text-muted-foreground hover:text-danger"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Сбросить правку
          </Button>
        </div>
      )}

      {/* Встроенный пресет читается двумя колонками: что делает и куда идёт.
          Свой пресет правится той же сеткой, но без неактивных ячеек: «Модель»
          нужна только API-режиму, «Внешний чат» — только внешнему и авто. */}
      {readOnly ? (
        <StageSummaryColumns doing={doingText} route={routeText} />
      ) : (
        <>
        <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <AgentField
            value={stage.agentId}
            options={agentOptions}
            onChange={agentId => onUpdate({ agentId })}
          />
          <KindField
            value={stage.kind}
            onChange={kind => onUpdate({ kind, icon: KIND_TO_ICON[kind] })}
          />
          <ModeField value={declaredMode} onChange={mode => onUpdate({ mode })} />

          {declaredMode !== 'external' && (
            <StageField label="Модель">
              <StageModelSelect
                model={stage.model}
                fallbackModel={stage.fallbackModel}
                onChange={next =>
                  onUpdate({ model: next.model, fallbackModel: next.fallbackModel })
                }
                title={`Модель этапа «${stage.label}»`}
              />
            </StageField>
          )}

          {declaredMode !== 'api' && (
            <StageField label="Внешний чат">
              <ExternalChatSelect
                value={stage.externalChatId ?? DEFAULT_EXTERNAL_CHAT_ID}
                onValueChange={value => onUpdate({ externalChatId: value })}
                agentId={stage.agentId}
                title={`Чаты для этапа «${stage.label}»`}
              />
            </StageField>
          )}
        </div>
        <p
          data-testid="stage-model-recommendation"
          className="mt-2 text-2xs leading-snug text-muted-foreground"
        >
          {stageModelRecommendation(stage)}
        </p>
        </>
      )}

      {/* Только то, чего нет в полях: цена и вход в обёртку. Модель и резерв
          повторять не нужно — они стоят выше своими полями. */}
      {/* Та же двухколоночная сетка, что у «Что делает / Куда идёт»: цена и
          вход в обёртку начинаются и заканчиваются на тех же осях. */}
      <div
        className={cn(
          STAGE_TWO_COLUMNS,
          'mt-2.5 items-center border-t border-zinc-100 pt-2.5 text-2xs text-muted-foreground dark:border-zinc-800'
        )}
      >
        <span data-testid={`pipeline-stage-estimate-${stage.id}`} className="min-w-0 break-words">
          Оценка: {estimateLabel}
        </span>
        <button
          type="button"
          data-testid={`pipelines-configure-wrapper-${stage.id}`}
          onClick={() =>
            emitAppCommand({
              type: 'open-agent-tab',
              tab: 'external',
              // Deep-link: «Обёртка этапа» сразу для агента этого этапа.
              workshop: {
                tab: 'wrapper',
                target: { kind: 'agent', agentId: stage.agentId },
              },
            })
          }
          className="inline-flex min-w-0 items-center gap-1 rounded-lg px-1.5 py-0.5 font-medium text-primary transition-colors hover:bg-primary/10 sm:justify-self-end"
        >
          <Wrench className="h-3.5 w-3.5" /> Настроить обёртку
        </button>
      </div>

      {resolvedMode === 'external' && (
        <div className="mt-2 space-y-1">
          <p className="break-words text-2xs leading-snug text-muted-foreground">
            {isChatLink(chat) ? (
              <a
                href={chat.url}
                target="_blank"
                rel="noreferrer"
                className="font-medium text-primary hover:underline dark:text-primary"
              >
                {chat.name} ↗
              </a>
            ) : (
              <span className="font-medium text-zinc-600 dark:text-zinc-300">{chat.name}</span>
            )}{' '}
            ({chat.ownerCountry}
            {chat.availability === 'restricted' ? ', нужен прокси' : ''}) — {chat.note}
          </p>
          {recommended.length > 0 && (
            <p className="break-words text-2xs leading-snug text-muted-foreground">
              Лучше всего для этого этапа:{' '}
              {recommended
                .slice(0, RECOMMENDED_CHATS_COLLAPSED_COUNT)
                .map(c => c.name)
                .join(', ')}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
