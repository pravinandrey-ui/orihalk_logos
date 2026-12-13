import React, { Fragment } from 'react';
import { cn } from '@/lib/utils';
import { resolveStepWindow } from '../../utils/pipelineWindow';
import {
  Check,
  ChevronDown,
  Clock,
  ListTodo,
  Minus,
  PenTool,
  Globe,
  Star,
  Wand2,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '../ui/button';
import { DisabledHint } from '../ui/disabled-hint';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import type { PipelineCurrentStage, ServiceStageRow } from './workspaceTypes';
import { primaryStageLabel } from './pipelineStageLabel';
import { stepModeLabel, stepModeName, type PipelineStepMode } from './stageModeLabels';
import { ChapterDoneChip } from './ChapterDoneChip';

/** Статус каждого шага пайплайна по его id (встроенному или своему). */
export type PipelineStepStatus = Record<string, boolean>;

/** Режим выполнения этапа: API / внешний чат / авто. */
export type { PipelineStepMode } from './stageModeLabels';

/** Описание шага пайплайна для чипсов (данные, а не хардкод). */
export interface PipelineStepDefinition {
  id: string;
  label: string;
  icon: LucideIcon;
  hint: string;
  /**
   * Агент этапа. Нужен меню «…»: пункт подменю выбирает этап **по агенту**, а не
   * по id шага — id в книге произвольный, агент стабилен.
   */
  agentId?: string;
}

/** Встроенные шаги пайплайна главы — используются как резервный список. */
const BUILT_IN_PIPELINE_STEPS: PipelineStepDefinition[] = [
  {
    id: 'plan',
    label: 'План',
    icon: ListTodo,
    hint: 'Структура главы от Архитектора сюжета',
  },
  {
    id: 'text',
    label: 'Текст',
    icon: PenTool,
    hint: 'Художественный текст от Мастера прозы',
  },
  {
    id: 'world',
    label: 'Мир',
    icon: Globe,
    hint: 'Обновление Библии мира по тексту главы',
  },
  {
    id: 'critique',
    label: 'Критика',
    icon: Star,
    hint: 'Разбор от Критика или отзыв Бета-читателя',
  },
  {
    id: 'revision',
    label: 'Ревизия',
    icon: Wand2,
    hint: 'Литературная правка и переработка текста',
  },
];

/** Вид чипса: выполнен / текущий / ожидает. */
type ChipState = 'done' | 'current' | 'pending';

/**
 * Чипс этапа. **Текущий чипс — это кнопка запуска**, остальные — только навигация.
 *
 * Выполненный и ожидающий этапы — пиктограмма `h-7 w-7`: подписи в строке
 * занимали ~150px и выдавливали правый кластер. Статус несут три тона
 * (docs/DESIGN_SYSTEM.md §4): `done` — `success/10`, `current` — сплошной
 * `primary` (единственное место, где он статус **и** действие),
 * `pending` — `zinc-100`.
 *
 * Текущий чипс носит `data-testid="action-bar-primary"` и доступное имя
 * «Запустить «Мир»»: главная кнопка рабочей зоны — он же, поэтому второго
 * контрола справа нет. `data-chip-id` есть у всех чипсов — по нему выбирают
 * этап независимо от того, стал он текущим или нет.
 */
const StageChip: React.FC<{
  step: PipelineStepDefinition;
  state: ChipState;
  mode?: PipelineStepMode;
  /** Есть ли ключ: «авто» без ключа уходит в чат, и тултип говорит это. */
  hasKey?: boolean;
  onSelect?: (stepId: string) => void;
  /** Запуск текущего этапа: есть только у текущего чипса. */
  onRun?: () => void;
  runBlocked?: boolean;
  runDisabled?: boolean;
  runLabel?: string;
}> = ({ step, state, mode, hasKey, onSelect, onRun, runBlocked, runDisabled, runLabel }) => {
  const Icon = step.icon;
  const isRun = state === 'current';
  const label = isRun
    ? runLabel ?? `Запустить «${step.label}»`
    : `${step.label}: ${state === 'done' ? 'выполнен' : 'ожидает'}`;
  /**
   * Почему текущий этап не запускается. Причина нужна и тултипу, и доступному
   * имени фокусируемой обёртки: `disabled`-кнопка сама подсказку не покажет.
   */
  const runReason = isRun
    ? runBlocked
      ? 'Сначала напишите текст главы — этап работает по нему.'
      : runDisabled
        ? 'Идёт другой агент — дождитесь его завершения.'
        : null
    : null;

  const chip = (
    <button
      type="button"
      onClick={isRun ? onRun : () => onSelect?.(step.id)}
      disabled={isRun ? runDisabled || runBlocked : undefined}
      aria-current={state === 'current' ? 'step' : undefined}
      aria-label={label}
      data-chip-id={step.id}
      data-testid={isRun ? 'action-bar-primary' : `pipeline-stage-chip-${step.id}`}
      className={cn(
        'flex h-7 shrink-0 items-center rounded-lg transition-colors disabled:pointer-events-none disabled:opacity-50',
        isRun ? 'min-w-7 gap-1 px-2' : 'w-7 justify-center p-0',
        state === 'done' &&
          'bg-success/10 text-success hover:bg-success/15 dark:bg-success/15 dark:text-success',
        // Текущий этап — единственное место, где `primary` заливка: он и статус,
        // и главное действие строки.
        isRun && 'bg-primary font-semibold text-primary-foreground shadow-sm', // design-allow: текущий этап = главное действие строки
        state === 'pending' &&
          'bg-zinc-100 text-muted-foreground hover:bg-zinc-200/70 hover:text-zinc-800 dark:bg-zinc-800/60 dark:text-zinc-400 dark:hover:text-zinc-100'
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      {isRun && (
        <span
          data-testid="pipeline-current-stage"
          className="min-w-0 max-w-[7rem] truncate text-2xs font-semibold phone:hidden"
        >
          {step.label}
        </span>
      )}
    </button>
  );

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {runReason ? (
          <DisabledHint reason={runReason} testId="pipeline-current-stage-blocked">
            {chip}
          </DisabledHint>
        ) : (
          chip
        )}
      </TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-[280px] text-xs leading-relaxed">
        <span className="block font-semibold">
          {step.label}
          {state === 'done' ? ' · выполнен' : isRun ? ' · текущий этап' : ''}
        </span>
        <span className="block text-2xs opacity-80">
          {step.hint}
          {mode ? ` · ${stepModeName(mode, hasKey)}` : ''}
        </span>
        <span className="mt-1 block text-2xs text-muted-foreground">
          {isRun
            ? runReason ?? 'Запустить · Cmd/Ctrl + Enter'
            : state === 'done'
              ? // Выполненный этап — только навигация, но выбор делает его
                // текущим, а запуск перезапишет результат: говорим об этом здесь,
                // до подтверждения в диалоге.
                'Клик — выбрать этап. Запуск выполнит этап заново и перезапишет результат.'
              : 'Клик — выбрать этап. Запуск — у текущего этапа.'}
        </span>
      </TooltipContent>
    </Tooltip>
  );
};

interface PipelineStepperProps {
  status: PipelineStepStatus;
  /** Активный пайплайн (по умолчанию — встроенные 5 шагов). */
  steps?: PipelineStepDefinition[];
  /** Режим каждого этапа по id — бейдж в списке «▼». */
  stageModes?: Record<string, PipelineStepMode>;
  /**
   * Настроен ли ключ API. При `false` «авто» показывается как «Чат»: маршрут
   * выбран за автора, и он должен видеть это до клика.
   */
  hasKey?: boolean;
  /**
   * Служебные этапы — третья группа «▾». В строку 48px не попадают: чипс там
   * либо навигация, либо главное действие, и третий вход в запуск запрещён.
   */
  serviceStages?: ServiceStageRow[];
  /**
   * Индекс текущего этапа, посчитанный правилом
   * (`pipelineResolve.resolveCurrentStageIndex`). `-1` — текущего нет: все
   * выполняемые этапы закрыты, и главного действия у строки тоже нет.
   */
  currentIndex?: number;
  /** Все выполняемые этапы закрыты — вместо кнопки рисуется «Глава завершена». */
  allDone?: boolean;
  /** Сколько этапов закрыто (бейдж в «▾» и подпись статус-чипса). */
  doneCount?: number;
  /** Сколько выполняемых этапов всего. */
  totalCount?: number;
  /** Выбор этапа из чипса или списка «▼» — навигация без запуска. */
  onSelectStage?: (stepId: string) => void;
  /** Запуск текущего этапа: тот же маршрут, что у `Cmd/Ctrl+Enter`. */
  onRunCurrentStage?: () => void;
  /** Этапу нужен текст главы, а его нет — текущий чипс гаснет с пояснением. */
  canRun?: boolean;
  /** Идёт любой агент — запуск недоступен. */
  isBusy?: boolean;
  /** Есть ли текст главы: от него зависит подпись «Написать текст / заново». */
  hasContent?: boolean;
  /** Готовый текущий этап (для подписи главного действия). */
  currentStage?: PipelineCurrentStage | null;
}

/**
 * Пайплайн главы чипсами: статус и навигация в верхней строке рабочей зоны.
 *
 * ```
 * [▣] [✎ Мир] [▣] [▾]
 * ```
 *
 *  - **текущий** чипс — кнопка запуска (сплошной `primary`, иконка этапа,
 *    подпись этапа): второго CTA в строке нет, иначе у одного действия было бы
 *    два входа;
 *  - остальные чипсы — только навигация: клик делает этап текущим и ничего не
 *    запускает;
 *  - `▾` — единственный вход в список всех этапов: группы «Текущий / Ожидают /
 *    Выполнено», режимы (`API` / `Чат` / `Авто`) и прогресс. Счётчиков «…N» в
 *    строке больше нет — они дублировали этот вход и добавляли шум;
 *  - чипсы видны на всех ширинах: на телефоне подпись текущего чипса скрыта, но
 *    `aria-label` («Написать текст», «Запустить «Мир»») остаётся.
 */
export const PipelineStepper: React.FC<PipelineStepperProps> = ({
  status,
  steps,
  stageModes,
  hasKey,
  serviceStages = [],
  currentIndex: currentIndexProp = -1,
  allDone,
  doneCount: doneCountProp,
  totalCount,
  onSelectStage,
  onRunCurrentStage,
  canRun = true,
  isBusy = false,
  hasContent = false,
  currentStage: currentStageInfo = null,
}) => {
  const stepList = steps && steps.length > 0 ? steps : BUILT_IN_PIPELINE_STEPS;
  if (stepList.length === 0) return null;

  // Второго правила «что считается текущим» здесь нет: индекс приходит из
  // `usePipelineView` (там же, где главная кнопка). Пока степпер считал его сам,
  // он не мог показать состояние «всё закрыто» — и после «Ревизии» подсвечивал
  // «План» как текущий этап.
  const currentIndex = currentIndexProp;
  const doneCount = doneCountProp ?? stepList.filter(s => status[s.id]).length;
  const totalDone = totalCount ?? stepList.length;
  const allClosed = allDone ?? (doneCount === totalDone);
  /** Текущего нет, но все этапы закрыты: место кнопки занимает статус. */
  const showChapterDone = currentIndex < 0 && allClosed;

  const groups: Array<{
    key: string;
    title: string;
    items: Array<{ step: PipelineStepDefinition; index: number }>;
  }> = [
    { key: 'current', title: 'Текущий', items: [] },
    { key: 'pending', title: 'Ожидают', items: [] },
    { key: 'done', title: 'Выполнено', items: [] },
  ];
  stepList.forEach((step, index) => {
    if (index === currentIndex) groups[0].items.push({ step, index });
    else if (status[step.id]) groups[2].items.push({ step, index });
    else groups[1].items.push({ step, index });
  });

  // Окно «предыдущий — текущий — следующий»: длинный пайплайн перестаёт
  // выдавливать правый кластер строки; скрытые из строки этапы открывает «▾».
  // Текущего нет (глава завершена) — окно встаёт на хвост пайплайна: последние
  // шаги и есть то, что автор только что прошёл.
  const window = resolveStepWindow(
    stepList,
    currentIndex >= 0 ? currentIndex : stepList.length - 1
  );

  /** Полный список этапов: открывается только «▾». */
  const stageList = (
    <DropdownMenuContent align="end" className="w-72 rounded-2xl p-1.5">
      {groups.map((group, groupIndex) => {
        if (group.items.length === 0) return null;
        return (
          <Fragment key={group.key}>
            {groupIndex > 0 && <DropdownMenuSeparator />}
            <DropdownMenuLabel className="px-2.5 py-1.5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
              {group.title}
            </DropdownMenuLabel>
            {group.items.map(({ step, index }) => {
              const mode = stageModes?.[step.id];
              return (
                <DropdownMenuItem
                  key={step.id}
                  onSelect={() => onSelectStage?.(step.id)}
                  data-testid={`pipeline-stage-option-${step.id}`}
                  className="cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2"
                >
                  <step.icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate text-xs font-medium text-zinc-800 dark:text-zinc-100">
                    {step.label}
                  </span>
                  {mode && (
                    <span className="shrink-0 text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {stepModeLabel(mode, hasKey)}
                    </span>
                  )}
                  {index === currentIndex ? (
                    <Check className="h-3.5 w-3.5 shrink-0 text-primary" />
                  ) : status[step.id] ? (
                    <Check className="h-3.5 w-3.5 shrink-0 text-success" />
                  ) : null}
                </DropdownMenuItem>
              );
            })}
          </Fragment>
        );
      })}

      {/* Служебные этапы: работают сами, выбора не требуют — поэтому пункты без
          действия, только статус по провенансу документа. */}
      {serviceStages.length > 0 && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="px-2.5 py-1.5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            Служебные · авто
          </DropdownMenuLabel>
          {serviceStages.map(row => {
            const Icon = row.icon;
            const stateLabel =
              row.state === 'done'
                ? 'выполнен'
                : row.state === 'waiting'
                  ? 'ждёт'
                  : 'нет провенанса';
            return (
              <DropdownMenuItem
                key={row.id}
                data-testid={`pipeline-service-stage-${row.id}`}
                aria-label={`${row.label}: ${stateLabel}`}
                className={cn(
                  'cursor-default items-start gap-2 rounded-xl px-2.5 py-2',
                  row.state === 'waiting' && 'text-warning'
                )}
              >
                <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-zinc-800 dark:text-zinc-100">
                    {row.label}
                  </span>
                  <span className="block truncate text-2xs text-muted-foreground">{row.when}</span>
                </span>
                {row.state === 'waiting' && (
                  <span className="shrink-0 text-2xs font-semibold text-warning">ждёт</span>
                )}
                {row.state === 'done' && (
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" aria-hidden />
                )}
                {row.state === 'idle' && (
                  <Minus className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                )}
                {row.state === 'waiting' && (
                  <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden />
                )}
              </DropdownMenuItem>
            );
          })}
        </>
      )}
    </DropdownMenuContent>
  );

  return (
    // Чипсы видны на всех ширинах: на телефоне это единственное место, где
    // назван текущий этап (подпись главной кнопки там скрыта).
    <div data-testid="pipeline-stepper" className="flex min-w-0 items-center gap-1.5">
      {window.visible.map(({ step, index }) => (
        <StageChip
          key={step.id}
          step={step}
          state={index === currentIndex ? 'current' : status[step.id] ? 'done' : 'pending'}
          mode={stageModes?.[step.id]}
          hasKey={hasKey}
          onSelect={onSelectStage}
          onRun={onRunCurrentStage}
          runBlocked={!canRun}
          runDisabled={isBusy}
          runLabel={primaryStageLabel(currentStageInfo, hasContent)}
        />
      ))}

      {/* Все этапы закрыты — главного действия нет. Место кнопки занимает
          статус: иначе строка возвращала «Запустить «План»» на готовой главе. */}
      {showChapterDone && <ChapterDoneChip doneCount={doneCount} totalCount={totalDone} />}

      {/* Список этапов: единственный вход в полный список — «▾». */}
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              {/* «▾» — третье действие строки: ghost-иконка, не «квадрат» с рамкой. */}
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Все этапы пайплайна: выполнено ${doneCount} из ${totalDone}`}
                data-testid="pipeline-stage-list"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="text-xs">
            Все этапы · выполнено {doneCount} из {totalDone}
          </TooltipContent>
        </Tooltip>
        {stageList}
      </DropdownMenu>
    </div>
  );
};
